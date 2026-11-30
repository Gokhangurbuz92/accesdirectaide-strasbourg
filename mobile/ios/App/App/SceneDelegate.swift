import UIKit
import Capacitor

/// AccesDirectAide iOS shell (B14). The web view shows https://www.accesdirectaide.fr (capacitor.config.json server.url); the website stays the
/// single source. Added here: a Universal Link to www.accesdirectaide.fr or accesdirectaide.fr opens that page inside the app (verified by the
/// apple-app-site-association file the owner publishes once the Apple Team ID exists).
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    static let siteHost = "www.accesdirectaide.fr"
    static let apexHost = "accesdirectaide.fr"

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = CAPBridgeViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)

        if let activity = connectionOptions.userActivities.first(where: { $0.activityType == NSUserActivityTypeBrowsingWeb }) {
            open(activity.webpageURL)
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
        if userActivity.activityType == NSUserActivityTypeBrowsingWeb {
            open(userActivity.webpageURL)
        }
    }

    /// Loads a website page from a Universal Link; any other host, scheme, port or credentials is ignored.
    static func siteLink(_ url: URL?) -> URL? {
        guard let url = url, url.scheme?.lowercased() == "https", url.port == nil, url.user == nil, url.password == nil,
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false), let host = url.host?.lowercased() else { return nil }
        if host == siteHost { return url }
        if host == apexHost {
            parts.host = siteHost
            return parts.url
        }
        return nil
    }

    private func open(_ url: URL?) {
        guard let target = SceneDelegate.siteLink(url) else { return }
        DispatchQueue.main.async { [weak self] in
            (self?.window?.rootViewController as? CAPBridgeViewController)?.webView?.load(URLRequest(url: target))
        }
    }
}
