package com.sabi.welcome

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Shader
import android.graphics.Typeface
import android.opengl.EGL14
import android.opengl.EGLConfig
import android.opengl.EGLContext
import android.opengl.EGLDisplay
import android.opengl.EGLSurface
import android.opengl.GLES20
import android.opengl.GLUtils
import android.os.SystemClock
import android.service.wallpaper.WallpaperService
import android.view.MotionEvent
import android.view.SurfaceHolder
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin

/**
 * Native OpenGL ES 2.0 Live Wallpaper Service for Android & HarmonyOS (2/3/4).
 *
 * Full parity with the sabi welcome screen:
 * - Renders the crisp `sabi` wordmark & frosted prism texture into OpenGL ES so the
 *   liquid glass orb genuinely refracts and magnifies the typography.
 * - Replays the 2.35s telephoto dolly-stretch + 3D rolling dimpled Kyoto moss dome
 *   + optical liquid glass orb entrance animation on every screen wake.
 * - Restores the adorable blinking & gaze-tracking vertical eyes (`| |`) inside the
 *   dark Void dome, reacting gently to touch and home-screen swipes.
 */
class SabiLiveWallpaperService : WallpaperService() {

    override fun onCreateEngine(): Engine = SabiGLEngine()

    inner class SabiGLEngine : Engine() {

        @Volatile private var visible = false
        @Volatile private var running = false
        @Volatile private var surfaceWidth = 1
        @Volatile private var surfaceHeight = 1
        @Volatile private var xOffset = 0.5f

        @Volatile private var touching = false
        @Volatile private var touchU = 0.5f
        @Volatile private var touchV = 0.22f
        @Volatile private var introStartMs = SystemClock.uptimeMillis()

        private var renderThread: Thread? = null
        private val renderLock = Object()

        override fun onCreate(surfaceHolder: SurfaceHolder?) {
            super.onCreate(surfaceHolder)
            setTouchEventsEnabled(true)
        }

        override fun onSurfaceCreated(holder: SurfaceHolder) {
            super.onSurfaceCreated(holder)
            running = true
            renderThread = Thread({ renderLoop(holder) }, "SabiWallpaperGL").apply { start() }
        }

        override fun onSurfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
            super.onSurfaceChanged(holder, format, width, height)
            surfaceWidth = max(1, width)
            surfaceHeight = max(1, height)
        }

        override fun onVisibilityChanged(isVisible: Boolean) {
            super.onVisibilityChanged(isVisible)
            visible = isVisible
            if (isVisible) {
                introStartMs = SystemClock.uptimeMillis()
                synchronized(renderLock) { renderLock.notifyAll() }
            }
        }

        override fun onOffsetsChanged(
            xOffset: Float,
            yOffset: Float,
            xOffsetStep: Float,
            yOffsetStep: Float,
            xPixelOffset: Int,
            yPixelOffset: Int
        ) {
            this.xOffset = xOffset
        }

        override fun onTouchEvent(event: MotionEvent) {
            val w = max(1, surfaceWidth).toFloat()
            val h = max(1, surfaceHeight).toFloat()
            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN, MotionEvent.ACTION_MOVE -> {
                    touching = true
                    touchU = (event.x / w).coerceIn(0.08f, 0.92f)
                    touchV = (1f - event.y / h).coerceIn(0.08f, 0.88f)
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    touching = false
                }
            }
            super.onTouchEvent(event)
        }

        override fun onSurfaceDestroyed(holder: SurfaceHolder) {
            super.onSurfaceDestroyed(holder)
            running = false
            visible = false
            synchronized(renderLock) { renderLock.notifyAll() }
            try {
                renderThread?.join(1500)
            } catch (_: InterruptedException) {
            }
            renderThread = null
        }

        private fun readTargetMode(): Float {
            val prefs = getSharedPreferences(MainActivity.PREFS_NAME, Context.MODE_PRIVATE)
            return if (prefs.getString(MainActivity.KEY_THEME, "moss") == "void") 1.0f else 0.0f
        }

        /**
         * Paints the crisp `sabi` wordmark (and subtle frosted glass prism in Moss mode)
         * onto an Android Bitmap and uploads it to an OpenGL ES 2.0 texture so the
         * liquid glass orb refracts the typography identically to the main app.
         */
        private fun uploadWordmarkTexture(texId: Int, width: Int, height: Int, isVoid: Boolean) {
            // Cap texture resolution to keep memory low while staying razor-sharp
            val scale = min(1f, 1080f / max(1, min(width, height)).toFloat())
            val w = max(64, (width * scale).toInt())
            val h = max(64, (height * scale).toInt())
            val minDim = min(w, h).toFloat()

            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            val cx = w * 0.5f
            val cy = h * 0.415f

            if (!isVoid) {
                val triR = minDim * 0.21f
                val path = Path().apply {
                    val x0 = cx - triR * 0.65f
                    val y0 = cy - triR * 0.75f
                    val x1 = cx + triR * 0.85f
                    val y1 = cy
                    val x2 = cx - triR * 0.65f
                    val y2 = cy + triR * 0.75f
                    moveTo(x0, y0)
                    quadTo(x1, y1 - triR * 0.08f, x1, y1)
                    quadTo(x1, y1 + triR * 0.08f, x2, y2)
                    quadTo(x0 - triR * 0.14f, cy, x0, y0)
                    close()
                }
                val triPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    style = Paint.Style.FILL
                    shader = LinearGradient(
                        cx - triR, cy - triR, cx + triR, cy + triR,
                        Color.argb(198, 255, 255, 255),
                        Color.argb(84, 235, 240, 236),
                        Shader.TileMode.CLAMP
                    )
                }
                canvas.drawPath(path, triPaint)
            }

            val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                textAlign = Paint.Align.CENTER
                textSize = minDim * (if (isVoid) 0.155f else 0.168f)
                typeface = if (isVoid) {
                    Typeface.create(Typeface.SANS_SERIF, Typeface.NORMAL)
                } else {
                    Typeface.create(Typeface.SERIF, Typeface.NORMAL)
                }
                color = if (isVoid) {
                    Color.argb(236, 242, 245, 248)
                } else {
                    Color.argb(220, 42, 46, 43)
                }
            }
            val fm = textPaint.fontMetrics
            val baseline = cy - (fm.ascent + fm.descent) * 0.5f
            canvas.drawText("sabi", cx, baseline, textPaint)

            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, texId)
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE)
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE)
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR)
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR)
            GLUtils.texImage2D(GLES20.GL_TEXTURE_2D, 0, bmp, 0)
            bmp.recycle()
        }

        private fun renderLoop(holder: SurfaceHolder) {
            var eglDisplay: EGLDisplay = EGL14.EGL_NO_DISPLAY
            var eglContext: EGLContext = EGL14.EGL_NO_CONTEXT
            var eglSurface: EGLSurface = EGL14.EGL_NO_SURFACE
            val texIds = IntArray(1)

            try {
                eglDisplay = EGL14.eglGetDisplay(EGL14.EGL_DEFAULT_DISPLAY)
                val version = IntArray(2)
                EGL14.eglInitialize(eglDisplay, version, 0, version, 1)

                val attribList = intArrayOf(
                    EGL14.EGL_RED_SIZE, 8,
                    EGL14.EGL_GREEN_SIZE, 8,
                    EGL14.EGL_BLUE_SIZE, 8,
                    EGL14.EGL_ALPHA_SIZE, 8,
                    EGL14.EGL_RENDERABLE_TYPE, EGL14.EGL_OPENGL_ES2_BIT,
                    EGL14.EGL_NONE
                )
                val configs = arrayOfNulls<EGLConfig>(1)
                val numConfigs = IntArray(1)
                EGL14.eglChooseConfig(eglDisplay, attribList, 0, configs, 0, 1, numConfigs, 0)
                val eglConfig = configs[0] ?: return

                val contextAttribs = intArrayOf(EGL14.EGL_CONTEXT_CLIENT_VERSION, 2, EGL14.EGL_NONE)
                eglContext = EGL14.eglCreateContext(eglDisplay, eglConfig, EGL14.EGL_NO_CONTEXT, contextAttribs, 0)
                eglSurface = EGL14.eglCreateWindowSurface(eglDisplay, eglConfig, holder, intArrayOf(EGL14.EGL_NONE), 0)
                EGL14.eglMakeCurrent(eglDisplay, eglSurface, eglSurface, eglContext)

                val program = buildProgram(VERT_SRC, FRAG_SRC)
                GLES20.glUseProgram(program)

                GLES20.glGenTextures(1, texIds, 0)
                val textTexId = texIds[0]

                val quad = floatArrayOf(-1f, -1f, 1f, -1f, -1f, 1f, -1f, 1f, 1f, -1f, 1f, 1f)
                val vertexBuffer: FloatBuffer = ByteBuffer
                    .allocateDirect(quad.size * 4)
                    .order(ByteOrder.nativeOrder())
                    .asFloatBuffer()
                    .put(quad)
                vertexBuffer.position(0)

                val aPos = GLES20.glGetAttribLocation(program, "a_pos")
                GLES20.glEnableVertexAttribArray(aPos)
                GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, vertexBuffer)

                val uRes = GLES20.glGetUniformLocation(program, "u_res")
                val uTime = GLES20.glGetUniformLocation(program, "u_time")
                val uOrbPos = GLES20.glGetUniformLocation(program, "u_orbPos")
                val uOrbVel = GLES20.glGetUniformLocation(program, "u_orbVel")
                val uOrbRadius = GLES20.glGetUniformLocation(program, "u_orbRadius")
                val uMode = GLES20.glGetUniformLocation(program, "u_mode")
                val uIntro = GLES20.glGetUniformLocation(program, "u_intro")
                val uRollAngle = GLES20.glGetUniformLocation(program, "u_rollAngle")
                val uSpinAngle = GLES20.glGetUniformLocation(program, "u_spinAngle")
                val uStretch = GLES20.glGetUniformLocation(program, "u_stretch")
                val uCamZoom = GLES20.glGetUniformLocation(program, "u_camZoom")
                val uGaze = GLES20.glGetUniformLocation(program, "u_gaze")
                val uTextTex = GLES20.glGetUniformLocation(program, "u_textTex")

                val startMs = SystemClock.uptimeMillis()
                var orbX = 0.28f
                var orbY = -0.32f
                var velX = 0.014f
                var velY = 0.024f
                var orbR = 0.06f
                var rollExtra = 0f
                var modeVal = readTargetMode()
                var lastIntroMs = introStartMs
                var gazeX = 0f
                var gazeY = 0f

                var texW = 0
                var texH = 0
                var texIsVoid: Boolean? = null

                while (running) {
                    if (!visible) {
                        synchronized(renderLock) {
                            while (running && !visible) {
                                try {
                                    renderLock.wait(250)
                                } catch (_: InterruptedException) {
                                }
                            }
                        }
                        continue
                    }

                    val now = SystemClock.uptimeMillis()
                    if (lastIntroMs != introStartMs) {
                        lastIntroMs = introStartMs
                        orbX = 0.28f
                        orbY = -0.32f
                        velX = 0.014f
                        velY = 0.024f
                        orbR = 0.06f
                    }

                    val targetMode = readTargetMode()
                    val isVoidNow = targetMode > 0.5f
                    if (texW != surfaceWidth || texH != surfaceHeight || texIsVoid != isVoidNow) {
                        uploadWordmarkTexture(textTexId, surfaceWidth, surfaceHeight, isVoidNow)
                        texW = surfaceWidth
                        texH = surfaceHeight
                        texIsVoid = isVoidNow
                    }

                    val t = (now - startMs) * 0.001f
                    val introAge = (now - introStartMs) * 0.001f

                    val introProgress = min(1f, max(0f, introAge / 2.35f))
                    val introEase = 1f - (1f - introProgress).pow(4f)
                    val camZoom = 1f - (1f - min(1f, introAge / 2.05f)).pow(3.6f)

                    val stretchBell = sin(min(1f, introAge / 1.8f) * PI.toFloat()) * (1f - introProgress).pow(1.4f)
                    val stretchX = 1f - stretchBell * 0.24f
                    val stretchY = 1f + stretchBell * 0.36f

                    val introRoll = (1f - (1f - introProgress).pow(3.2f)) * 4.6f
                    val ambientRoll = introAge * 0.18f
                    rollExtra += (velY * 5.0f - velX * 2.8f)
                    val totalRoll = introRoll + ambientRoll + rollExtra + (xOffset - 0.5f) * 1.4f
                    val spinAngle = (1f - introProgress).pow(3f) * 2.25f

                    modeVal += (targetMode - modeVal) * 0.08f

                    val tx: Float
                    val ty: Float
                    if (touching) {
                        tx = touchU
                        ty = touchV
                    } else {
                        val arcAngle = sin(t * 0.52f) * 0.34f + (xOffset - 0.5f) * 0.32f
                        tx = 0.5f + sin(arcAngle) * 0.24f * introEase
                        ty = 0.185f - (1f - cos(arcAngle)) * 0.10f + cos(t * 0.78f) * 0.012f * introEase
                    }

                    // Cute eye gaze smoothly looks toward touch or gentle idle drift
                    val targetGazeX = if (touching) (touchU - 0.5f) * 0.06f else (xOffset - 0.5f) * 0.045f + sin(t * 0.65f) * 0.012f
                    val targetGazeY = if (touching) (touchV - 0.25f) * 0.04f else cos(t * 0.48f) * 0.008f
                    gazeX += (targetGazeX - gazeX) * 0.1f
                    gazeY += (targetGazeY - gazeY) * 0.1f

                    val k = if (touching) 0.18f else 0.055f
                    val damp = if (touching) 0.74f else 0.84f
                    velX = (velX + (tx - orbX) * k) * damp
                    velY = (velY + (ty - orbY) * k) * damp
                    orbX += velX
                    orbY += velY
                    orbR += (0.215f - orbR) * 0.075f

                    GLES20.glViewport(0, 0, surfaceWidth, surfaceHeight)
                    GLES20.glActiveTexture(GLES20.GL_TEXTURE0)
                    GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, textTexId)
                    GLES20.glUniform1i(uTextTex, 0)

                    GLES20.glUniform2f(uRes, surfaceWidth.toFloat(), surfaceHeight.toFloat())
                    GLES20.glUniform1f(uTime, t)
                    GLES20.glUniform2f(uOrbPos, orbX, orbY)
                    GLES20.glUniform2f(uOrbVel, velX, velY)
                    GLES20.glUniform1f(uOrbRadius, orbR)
                    GLES20.glUniform1f(uMode, modeVal)
                    GLES20.glUniform1f(uIntro, introEase)
                    GLES20.glUniform1f(uRollAngle, totalRoll)
                    GLES20.glUniform1f(uSpinAngle, spinAngle)
                    GLES20.glUniform2f(uStretch, stretchX, stretchY)
                    GLES20.glUniform1f(uCamZoom, camZoom)
                    GLES20.glUniform2f(uGaze, gazeX, gazeY)

                    GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 6)
                    EGL14.eglSwapBuffers(eglDisplay, eglSurface)

                    val frameCost = SystemClock.uptimeMillis() - now
                    val sleepMs = 16L - frameCost
                    if (sleepMs > 1L) {
                        try {
                            Thread.sleep(sleepMs)
                        } catch (_: InterruptedException) {
                        }
                    }
                }
            } finally {
                if (texIds[0] != 0) {
                    GLES20.glDeleteTextures(1, texIds, 0)
                }
                if (eglDisplay != EGL14.EGL_NO_DISPLAY) {
                    EGL14.eglMakeCurrent(eglDisplay, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_SURFACE, EGL14.EGL_NO_CONTEXT)
                    if (eglSurface != EGL14.EGL_NO_SURFACE) EGL14.eglDestroySurface(eglDisplay, eglSurface)
                    if (eglContext != EGL14.EGL_NO_CONTEXT) EGL14.eglDestroyContext(eglDisplay, eglContext)
                    EGL14.eglTerminate(eglDisplay)
                }
            }
        }

        private fun compileShader(type: Int, src: String): Int {
            val s = GLES20.glCreateShader(type)
            GLES20.glShaderSource(s, src)
            GLES20.glCompileShader(s)
            return s
        }

        private fun buildProgram(vs: String, fs: String): Int {
            val p = GLES20.glCreateProgram()
            GLES20.glAttachShader(p, compileShader(GLES20.GL_VERTEX_SHADER, vs))
            GLES20.glAttachShader(p, compileShader(GLES20.GL_FRAGMENT_SHADER, fs))
            GLES20.glLinkProgram(p)
            return p
        }
    }

    companion object {
        private const val VERT_SRC = """
            attribute vec2 a_pos;
            varying vec2 v_uv;
            void main() {
                v_uv = a_pos * 0.5 + 0.5;
                gl_Position = vec4(a_pos, 0.0, 1.0);
            }
        """

        private const val FRAG_SRC = """
            precision highp float;

            varying vec2 v_uv;

            uniform vec2 u_res;
            uniform float u_time;
            uniform vec2 u_orbPos;
            uniform vec2 u_orbVel;
            uniform float u_orbRadius;
            uniform float u_mode;
            uniform float u_intro;
            uniform float u_rollAngle;
            uniform float u_spinAngle;
            uniform vec2 u_stretch;
            uniform float u_camZoom;
            uniform vec2 u_gaze;
            uniform sampler2D u_textTex;

            float hash21(vec2 p) {
                p = fract(p * vec2(127.1, 311.7));
                p += dot(p, p + 34.53);
                return fract(p.x * p.y);
            }

            vec2 hash22(vec2 p) {
                vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
                p3 += dot(p3, p3.yzx + 33.33);
                return fract((p3.xx + p3.yz) * p3.zy);
            }

            float noise(vec2 p) {
                vec2 i = floor(p);
                vec2 f = fract(p);
                vec2 u = f * f * (3.0 - 2.0 * f);
                return mix(
                    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
                    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
                    u.y
                );
            }

            float fbm(vec2 p) {
                float v = 0.0;
                float a = 0.5;
                mat2 m = mat2(0.8, -0.6, 0.6, 0.8);
                for (int i = 0; i < 4; i++) {
                    v += a * noise(p);
                    p = m * p * 2.03 + vec2(1.3, 4.7);
                    a *= 0.5;
                }
                return v;
            }

            float mossDimples(vec2 p) {
                vec2 n = floor(p);
                vec2 f = fract(p);
                float minDist = 1.0;
                for (int y = -1; y <= 1; y++) {
                    for (int x = -1; x <= 1; x++) {
                        vec2 g = vec2(float(x), float(y));
                        vec2 o = hash22(n + g);
                        vec2 r = g + o - f;
                        minDist = min(minDist, dot(r, r));
                    }
                }
                return 1.0 - clamp(sqrt(minDist) * 1.18, 0.0, 1.0);
            }

            float mossTriplanar(vec3 n, float scale) {
                vec3 w = pow(abs(n), vec3(3.0));
                w /= (w.x + w.y + w.z + 1e-5);
                float tx = mossDimples(n.yz * scale + vec2(1.3, 2.7));
                float ty = mossDimples(n.xz * scale + vec2(4.1, 0.8));
                float tz = mossDimples(n.xy * scale + vec2(2.5, 5.3));
                return tx * w.x + ty * w.y + tz * w.z;
            }

            vec3 rotX(vec3 v, float a) {
                float c = cos(a), s = sin(a);
                return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
            }
            vec3 rotY(vec3 v, float a) {
                float c = cos(a), s = sin(a);
                return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
            }
            vec3 rotZ(vec3 v, float a) {
                float c = cos(a), s = sin(a);
                return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
            }

            // Capsule SDF for the cute blinking vertical eyes (`| |`)
            float capsuleSDF(vec2 p, float halfH, float r) {
                p.y -= clamp(p.y, -halfH, halfH);
                return length(p) - r;
            }

            vec4 sampleWordmark(vec2 uv) {
                float textZoom = mix(1.14, 1.0, u_intro);
                vec2 txtUV = (uv - vec2(0.5, 0.585)) * textZoom + vec2(0.5, 0.585)
                           - vec2(0.0, (1.0 - u_intro) * 0.026);
                // Flip Y because Android Bitmap Y=0 is top while GL V=0 is bottom
                vec2 bmpUV = vec2(txtUV.x, 1.0 - txtUV.y);
                return texture2D(u_textTex, clamp(bmpUV, 0.0, 1.0));
            }

            vec3 sampleMossScene(vec2 uv, float t) {
                vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
                vec2 p = (uv - 0.5) * aspect;

                vec3 bg = mix(vec3(0.928, 0.952, 0.942), vec3(0.974, 0.980, 0.976), smoothstep(0.14, 0.85, uv.y));
                bg += (hash21(uv * u_res * 0.7) - 0.5) * 0.006;

                float wordAlpha = smoothstep(0.15, 0.92, u_intro);
                if (wordAlpha > 0.002) {
                    vec4 txt = sampleWordmark(uv);
                    bg = mix(bg, txt.rgb, txt.a * wordAlpha);
                }

                float stoneScale = mix(0.36, 1.0, u_camZoom);
                float domeY = mix(-0.84, -0.52, u_camZoom);
                float domeR = 0.45 * stoneScale;
                vec2 d1 = (p - vec2(0.0, domeY)) / u_stretch;
                float dist1 = length(d1);

                if (dist1 < domeR + 0.07) {
                    float halo = smoothstep(domeR + 0.07, domeR - 0.01, dist1);
                    bg = mix(bg, vec3(0.84, 0.92, 0.87), halo * 0.35 * u_camZoom);
                }

                if (dist1 < domeR) {
                    float h1 = sqrt(max(0.0, 1.0 - (dist1 / domeR) * (dist1 / domeR)));
                    vec3 baseN = normalize(vec3(d1 / domeR, h1));
                    vec3 rolled = rotZ(rotY(rotX(baseN, u_rollAngle), u_rollAngle * 0.35), u_spinAngle * 0.5);

                    float tuft1 = mossTriplanar(rolled, 22.0);
                    float tuft2 = mossTriplanar(rolled, 44.0);
                    float organic = fbm(rolled.xy * 4.2 + rolled.z * 2.0);
                    float bump = tuft1 * 0.64 + tuft2 * 0.24 + organic * 0.12;

                    float eps = 0.013;
                    float bx = mossTriplanar(normalize(rolled + vec3(eps, 0.0, 0.0)), 22.0) - tuft1;
                    float by = mossTriplanar(normalize(rolled + vec3(0.0, eps, 0.0)), 22.0) - tuft1;
                    vec3 mossN = normalize(baseN + vec3(-bx, -by, 0.0) * 3.0);

                    vec3 keyLight = normalize(vec3(0.54, 0.65, 0.55));
                    vec3 rimLight = normalize(vec3(-0.35, 0.82, 0.45));
                    float diff = max(dot(mossN, keyLight), 0.0);
                    float rim = pow(1.0 - max(baseN.z, 0.0), 2.5) * max(dot(baseN, rimLight) * 0.5 + 0.5, 0.0);

                    vec3 halfVec = normalize(keyLight + vec3(0.0, 0.0, 1.0));
                    float dewSpec = pow(max(dot(mossN, halfVec), 0.0), 24.0) * smoothstep(0.42, 0.92, tuft1);

                    vec3 deepMoss = vec3(0.075, 0.155, 0.112);
                    vec3 midMoss  = vec3(0.215, 0.365, 0.245);
                    vec3 goldTip  = vec3(0.755, 0.785, 0.490);

                    vec3 mossCol = mix(deepMoss, midMoss, smoothstep(0.06, 0.68, diff * 0.85 + bump * 0.36));
                    mossCol = mix(mossCol, goldTip, smoothstep(0.50, 0.95, diff * 0.78 + bump * 0.42) * 0.82);
                    mossCol += vec3(0.92, 0.96, 0.78) * dewSpec * 0.58;
                    mossCol += vec3(0.66, 0.88, 0.80) * rim * 0.42;

                    float edgeMask = smoothstep(domeR, domeR - 0.012, dist1);
                    bg = mix(bg, mossCol, edgeMask);
                }
                return bg;
            }

            vec3 sampleVoidScene(vec2 uv, float t) {
                vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
                vec2 p = (uv - 0.5) * aspect;

                vec3 bg = vec3(0.016, 0.018, 0.020);
                float speck = step(0.9978, hash21(floor(uv * u_res * 0.35)));
                bg += vec3(0.7, 0.78, 0.86) * speck * 0.22 * (0.5 + 0.5 * sin(t * 1.3 + uv.x * 18.0));

                float wordAlpha = smoothstep(0.15, 0.92, u_intro);
                if (wordAlpha > 0.002) {
                    vec4 txt = sampleWordmark(uv);
                    bg = mix(bg, txt.rgb, txt.a * wordAlpha);
                }

                float domeY = mix(-0.84, -0.52, u_camZoom);
                float domeR = 0.45 * mix(0.38, 1.0, u_camZoom);
                vec2 dp = p - vec2(0.0, domeY);
                float dd = length(dp);
                if (dd < domeR + 0.09) {
                    float rimGlow = exp(-abs(dd - domeR) * 28.0) * smoothstep(-0.1, 0.35, dp.y / domeR);
                    bg += vec3(0.75, 0.82, 0.88) * rimGlow * 0.55;
                }
                if (dd < domeR) {
                    float hz = sqrt(max(0.0, 1.0 - (dd / domeR) * (dd / domeR)));
                    float fres = pow(1.0 - hz, 3.0);
                    vec3 domeCol = vec3(0.045, 0.055, 0.068) + vec3(0.58, 0.66, 0.74) * fres * 0.42;
                    bg = mix(bg, domeCol, smoothstep(domeR, domeR - 0.01, dd));

                    // Adorable blinking & gaze-tracking vertical eyes (`| |`) inside the dark dome!
                    float blinkCycle = mod(t, 4.2);
                    float blink = 1.0 - smoothstep(3.88, 3.96, blinkCycle) * (1.0 - smoothstep(4.02, 4.12, blinkCycle));
                    float eyeHalfH = max(0.001, 0.0155 * blink);
                    vec2 eyeCenter = vec2(0.0, domeY + 0.27) + u_gaze;
                    float eL = smoothstep(0.0025, -0.001, capsuleSDF(p - (eyeCenter + vec2(-0.019, 0.0)), eyeHalfH, 0.0062));
                    float eR = smoothstep(0.0025, -0.001, capsuleSDF(p - (eyeCenter + vec2( 0.019, 0.0)), eyeHalfH, 0.0062));
                    float eyeGlow = exp(-length(p - (eyeCenter + vec2(-0.019, 0.0))) * 26.0)
                                  + exp(-length(p - (eyeCenter + vec2( 0.019, 0.0))) * 26.0);
                    bg += vec3(0.95, 0.97, 1.0) * (eL + eR) * 0.92 * u_camZoom;
                    bg += vec3(0.72, 0.84, 0.96) * eyeGlow * 0.14 * u_camZoom;
                }
                return bg;
            }

            vec3 sampleScene(vec2 uv, float t) {
                if (u_mode < 0.01) return sampleMossScene(uv, t);
                if (u_mode > 0.99) return sampleVoidScene(uv, t);
                return mix(sampleMossScene(uv, t), sampleVoidScene(uv, t), u_mode);
            }

            float orbSDF(vec2 p, float R, float t, vec2 vel) {
                float ang = atan(p.y, p.x);
                float speed = clamp(length(vel) * 18.0, 0.0, 0.14);
                vec2 vDir = speed > 0.001 ? normalize(vel) : vec2(1.0, 0.0);
                float stretch = dot(normalize(p + 1e-5), vDir);
                float wobble = (0.010 + speed * 0.20) * (
                    0.6 * sin(ang * 3.0 + t * 1.4) +
                    0.4 * cos(ang * 2.0 - t * 1.1)
                );
                return length(p) - R * (1.0 + wobble + stretch * stretch * speed * 0.35);
            }

            void main() {
                vec2 aspect = vec2(u_res.x / u_res.y, 1.0);
                vec2 uv = v_uv;
                float t = u_time;

                vec3 col = sampleScene(uv, t);

                vec2 pOrbRaw = (uv - u_orbPos) * aspect;
                float cSpin = cos(u_spinAngle), sSpin = sin(u_spinAngle);
                vec2 pOrb = (mat2(cSpin, -sSpin, sSpin, cSpin) * pOrbRaw) / u_stretch;
                float R = u_orbRadius;
                float d = orbSDF(pOrb, R, t, u_orbVel);

                if (d > -0.01 && d < 0.085) {
                    float outerGlow = exp(-max(d, 0.0) * 36.0);
                    if (u_mode < 0.5) {
                        col *= (1.0 - outerGlow * 0.08);
                        col += vec3(0.76, 0.92, 0.88) * outerGlow * 0.07;
                    } else {
                        col += vec3(0.58, 0.70, 0.82) * outerGlow * 0.18;
                    }
                }

                float mask = smoothstep(0.004, -0.004, d);
                if (mask > 0.001) {
                    vec2 nXY = pOrb / max(R, 0.001);
                    float r2 = clamp(dot(nXY, nXY), 0.0, 0.996);
                    float nZ = sqrt(1.0 - r2);
                    vec3 N = normalize(vec3(nXY, nZ));

                    float edgeBend = pow(r2, 1.35);
                    float magBase = 0.085 * (0.35 + 1.18 * edgeBend);
                    float caSpread = 0.015 * edgeBend;

                    vec2 uvR = uv - nXY * (magBase + caSpread) / aspect;
                    vec2 uvG = uv - nXY * (magBase) / aspect;
                    vec2 uvB = uv - nXY * (magBase - caSpread) / aspect;

                    vec3 refracted;
                    refracted.r = sampleScene(uvR, t).r;
                    refracted.g = sampleScene(uvG, t).g;
                    refracted.b = sampleScene(uvB, t).b;

                    float fresnel = pow(1.0 - nZ, 3.1);
                    float crispRim = smoothstep(0.014, 0.0, abs(d + 0.003));

                    vec3 lightTop = normalize(vec3(-0.22, 0.78, 0.58));
                    vec3 lightBot = normalize(vec3(0.34, -0.74, 0.44));
                    float specTop = pow(max(dot(N, lightTop), 0.0), 26.0);
                    float specArc = smoothstep(0.55, 0.96, dot(N, normalize(vec3(0.0, 0.86, 0.50)))) * pow(1.0 - nZ, 1.5);
                    float specBot = pow(max(dot(N, lightBot), 0.0), 14.0) * 0.35;

                    vec3 rimTintLight = mix(vec3(0.64, 0.94, 0.90), vec3(0.99, 0.96, 0.84), smoothstep(-0.6, 0.7, nXY.x));
                    vec3 rimTintDark  = mix(vec3(0.76, 0.86, 0.96), vec3(0.96, 0.98, 1.00), smoothstep(-0.6, 0.7, nXY.y));
                    vec3 rimTint = mix(rimTintLight, rimTintDark, u_mode);

                    vec3 glassCol = refracted;
                    glassCol = mix(glassCol, glassCol * 1.05 + vec3(0.018, 0.036, 0.032), (1.0 - u_mode) * 0.42);
                    glassCol += rimTint * fresnel * mix(0.88, 0.68, u_mode);
                    glassCol += vec3(1.0) * (specTop * 0.74 + specArc * 0.52 + specBot * 0.35);
                    glassCol += rimTint * crispRim * mix(0.74, 0.58, u_mode);

                    col = mix(col, glassCol, mask);
                }

                gl_FragColor = vec4(col, 1.0);
            }
        """
    }
}
