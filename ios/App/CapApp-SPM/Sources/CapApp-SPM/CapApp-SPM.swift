import UIKit
import Capacitor
import AppPlugin
import SplashScreenPlugin
import StatusBarPlugin
import HealthPlugin
import LocalNotificationsPlugin

public let isCapacitorApp = true

/// Capacitor finds plugins with NSClassFromString after reading packageClassList.
/// Swift classes in these static SPM libraries are dropped by the linker unless
/// something in the app target references them, and the JS bridge then uses the
/// web stub. Calling this from AppDelegate keeps the classes in the signed binary.
public enum CapacitorPluginRegistration {
    public static func load() {
        _ = AppPlugin.self
        _ = SplashScreenPlugin.self
        _ = StatusBarPlugin.self
        _ = HealthPlugin.self
        _ = LocalNotificationsPlugin.self
    }
}

/// Registers Health on the bridge itself. Name lookup can still miss the class,
/// and the web stub never calls HealthKit, so the app never appears in
/// Settings → Health → Data Access & Devices. This instance is registered
/// before the web view loads.
/// Open, not public: the App target subclasses this to register the Live Activity
/// plugin. Capacitor sync rewrites Package.swift only and leaves this file alone.
open class PepStepBridgeViewController: CAPBridgeViewController {
    open override func capacitorDidLoad() {
        bridge?.registerPluginInstance(HealthPlugin())
        bridge?.registerPluginInstance(LocalNotificationsPlugin())
        lockWebViewToVerticalScroll()
    }

    public override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        lockWebViewToVerticalScroll()
    }

    private func lockWebViewToVerticalScroll() {
        guard let scrollView = webView?.scrollView else { return }
        if scrollView.bounces { scrollView.bounces = false }
        if scrollView.alwaysBounceHorizontal { scrollView.alwaysBounceHorizontal = false }
        if scrollView.showsHorizontalScrollIndicator { scrollView.showsHorizontalScrollIndicator = false }
        if !scrollView.isDirectionalLockEnabled { scrollView.isDirectionalLockEnabled = true }
        if scrollView.bouncesZoom { scrollView.bouncesZoom = false }
        if scrollView.minimumZoomScale != 1 { scrollView.minimumZoomScale = 1 }
        if scrollView.maximumZoomScale != 1 { scrollView.maximumZoomScale = 1 }
        if scrollView.pinchGestureRecognizer?.isEnabled != false {
            scrollView.pinchGestureRecognizer?.isEnabled = false
        }
    }
}
