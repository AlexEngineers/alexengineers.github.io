import Observation
import WebKit

/// A URL that SwiftUI sheets can present.
struct IdentifiableURL: Identifiable {
    let id = UUID()
    let url: URL
}

/// A window the site opened with `window.open` (usually a sign-in pop-up).
@Observable
final class PopupPage: Identifiable {
    let id = UUID()
    let webView: WKWebView
    var host: String = ""

    @ObservationIgnored private var urlObservation: NSKeyValueObservation?

    init(webView: WKWebView) {
        self.webView = webView
        urlObservation = webView.observe(\.url, options: [.initial, .new]) { [weak self] webView, _ in
            self?.host = webView.url?.host ?? ""
        }
    }
}

/// Shared state between the web view and the SwiftUI chrome around it.
@MainActor
@Observable
final class BrowserModel {
    var progress: Double = 0
    var isLoading = false
    var canGoBack = false
    var canGoForward = false
    var loadError: String?

    var popup: PopupPage?
    var safariPage: IdentifiableURL?
    var sharedFile: IdentifiableURL?
    var toast: String?

    @ObservationIgnored weak var webView: WKWebView?

    /// The page to open at launch: the last page you were on, or the home page.
    var startURL: URL {
        if let saved = UserDefaults.standard.url(forKey: AppConfig.lastURLKey),
           AppConfig.isAppURL(saved) {
            return saved
        }
        return AppConfig.homeURL
    }

    func remember(_ url: URL?) {
        guard let url, AppConfig.isAppURL(url) else { return }
        UserDefaults.standard.set(url, forKey: AppConfig.lastURLKey)
    }

    func reload() {
        loadError = nil
        guard let webView else { return }
        if webView.url == nil {
            webView.load(URLRequest(url: startURL))
        } else {
            webView.reload()
        }
    }

    func goHome() {
        loadError = nil
        webView?.load(URLRequest(url: AppConfig.homeURL))
    }

    func goBack() { webView?.goBack() }
    func goForward() { webView?.goForward() }

    func closePopup() {
        popup = nil
    }

    /// Called once the pop-up sheet is gone, however it closed. If the pop-up
    /// ended on the site itself (a finished sign-in), reload so the main page
    /// picks up the new session.
    func popupDidDisappear(lastURL: URL?) {
        if AppConfig.isAppURL(lastURL) {
            webView?.reload()
        }
    }
}
