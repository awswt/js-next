package com.jiangshen.game;

import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

/**
 * 「将神」Android 壳入口：横屏沉浸式游戏窗口。
 *
 * <p>窗口采用 edge-to-edge：{@code setDecorFitsSystemWindows(false)} 后 WebView 铺满整块屏幕
 * （包括刘海 / 挖孔区域），不再额外设置 "adjustMarginsForEdgeToEdge"，也不消费 WebView 的
 * WindowInsets，这样系统 Insets 会原样下发到 WebView，由 Chromium 映射成 CSS
 * {@code env(safe-area-inset-*)}，前端再用 {@code .hud-safe} 等样式避让安全区。</p>
 *
 * <p>系统状态栏 / 导航栏 / 手势条通过 WindowInsetsControllerCompat 隐藏；用户从屏幕边缘滑动时
 * 以半透明临时栏的形式短暂出现（BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE），随后自动隐藏，
 * 不会把布局顶回非沉浸状态。横竖屏由 Manifest 的 sensorLandscape 锁定为横屏。</p>
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();

        // 允许内容延伸进刘海 / 挖孔区域；横屏时挖孔位于左右短边，CSS env(safe-area-inset-left/right) 才有意义。
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowManager.LayoutParams attributes = window.getAttributes();
            attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
            window.setAttributes(attributes);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attributes = window.getAttributes();
            attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attributes);
        }

        // 游戏进行中保持屏幕常亮。
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // 关闭「系统栏占位」的适配：内容区域扩展到整屏（Android 15 强制 edge-to-edge，这里主动显式声明）。
        WindowCompat.setDecorFitsSystemWindows(window, false);

        // 允许游戏 WebView 立即播放背景音乐与首击音效，无需等待二次手势拦截。
        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            WebSettings settings = webView.getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
        }

        applyImmersiveMode();
    }

    @Override
    public void onResume() {
        super.onResume();
        // 从后台、通知栏或其它应用返回时重新进入沉浸式。
        applyImmersiveMode();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // 通知栏、音量/电源对话框、分屏等夺走焦点后系统栏可能被重新显示，重新获得焦点时再次隐藏。
        if (hasFocus) {
            applyImmersiveMode();
        }
    }

    /**
     * 隐藏状态栏与导航栏（含手势导航条），并允许边缘滑动临时唤出。
     */
    private void applyImmersiveMode() {
        Window window = getWindow();
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller == null) {
            return;
        }
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
