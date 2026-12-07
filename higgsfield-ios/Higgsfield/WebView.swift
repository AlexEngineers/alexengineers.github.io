import SwiftUI
import WebKit

/// The full-screen web view that hosts the site.
struct WebView: UIViewRepresentable {
    let model: BrowserModel

    func makeCoordinator() -> WebCoordinator {
        WebCoordinator(model: model)
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WebViewFactory.configuration()
        context.coordinator.installChatTools(in: configuration.userContentController)
        let webView = WebViewFactory.make(configuration: configuration)
        context.coordinator.attach(to: webView)
        model.webView = webView
        webView.load(URLRequest(url: model.startURL))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}
}

/// Shows an existing web view (used for pop-up windows).
struct ExistingWebView: UIViewRepresentable {
    let webView: WKWebView

    func makeUIView(context: Context) -> WKWebView { webView }
    func updateUIView(_ webView: WKWebView, context: Context) {}
}

enum WebViewFactory {
    @MainActor
    static func configuration() -> WKWebViewConfiguration {
        let configuration = WKWebViewConfiguration()
        // The default store persists cookies and local storage, so you stay signed in.
        configuration.websiteDataStore = .default()
        configuration.allowsInlineMediaPlayback = true
        configuration.allowsPictureInPictureMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.applicationNameForUserAgent = AppConfig.safariUserAgentSuffix
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        return configuration
    }

    @MainActor
    static func make(configuration: WKWebViewConfiguration) -> WKWebView {
        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = true
        // No white flash while a page loads.
        webView.isOpaque = false
        webView.backgroundColor = AppConfig.backgroundColor
        webView.scrollView.backgroundColor = AppConfig.backgroundColor
        webView.scrollView.keyboardDismissMode = .interactive
        #if DEBUG
        // Lets you debug the page from Safari on a Mac: Develop menu > your iPhone.
        webView.isInspectable = true
        #endif
        return webView
    }
}
