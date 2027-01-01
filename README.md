# sabi — 侘寂液态玻璃欢迎界面 Demo（Web + Android / 鸿蒙 APK 工程）

以侘寂（Wabi-Sabi）为灵感、融合实时 WebGL 光学液态玻璃位移折射、3D 滚动苔藓穹顶与失重碰撞标本拼贴的互动欢迎界面。

## 打包为安卓 / 鸿蒙手机可安装的 APK

支持 **Android 7.0+** 以及 **鸿蒙 HarmonyOS 2 / 3 / 4** 手机直接下载安装（离线内置全部资源，开启硬件加速与全面屏沉浸模式）。

### 方式 A：GitHub Actions 云端一键出包（无需本机安装 Android Studio）
1. 在 GitHub 新建一个仓库，将本目录（`wabi-sabi-welcome`）推送上去：
   ```bash
   git init
   git add .
   git commit -m "init sabi welcome demo"
   git branch -M main
   git remote add origin <你的仓库地址>
   git push -u origin main
   ```
2. 打开仓库的 **Actions** 页面，等待 **Build Android APK** 自动运行完成（约 2 分钟）。
3. 在运行结果底部的 **Artifacts** 中下载 `sabi-demo-apk`，解压得到 `sabi-demo.apk` 传到手机即可直接安装体验。

### 方式 B：使用 Android Studio 本地编译
1. 在 Android Studio 中直接打开本目录下的 `android/` 文件夹。
2. 等待 Gradle 自动同步完成后，点击菜单 **Build → Build Bundle(s) / APK(s) → Build APK(s)**。
3. 生成的 APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。

## 设为手机实时交互动态壁纸（锁屏 + 桌面）

安装包内已内置原生 **OpenGL ES 2.0 `WallpaperService`**（无需 WebView 常驻，息屏自动休眠省电）：
1. 安装 `sabi-demo.apk` 并打开 **sabi** App。
2. 在 App 右上角切换你喜欢的风格（**苔露 · Moss** 或 **墨镜 · Void**），然后直接点击右上角 **「设为壁纸」**。
3. 在系统预览页点击 **「设置壁纸 → 主屏幕和锁定屏幕」** 即可完成：
   - 每次点亮屏幕自动重播「长距离拉伸 + 3D 滚动苔藓 + 液态玻璃折射」入场动画；
   - 在桌面滑动切屏或手指拖动时，液态玻璃球实时跟随折射与滚动。

> 若你修改了根目录的 `index.html`、`styles.css` 或 `liquid-glass.js`，本地打包前同步拷贝到 `android/app/src/main/assets/www/` 即可（GitHub Actions 会自动同步）。
