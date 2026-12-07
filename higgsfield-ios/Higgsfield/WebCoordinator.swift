import UIKit
import WebKit

/// Handles everything the web view asks the app to decide: which links stay
/// inside, pop-up windows, downloads, JavaScript alerts and load errors.
@MainActor
final class WebCoordinator: NSObject {
    private let model: BrowserModel
    private weak var mainWebView: WKWebView?
    private var observations: [NSKeyValueObservation] = []
    private var downloadDestinations: [ObjectIdentifier: URL] = [:]

    init(model: BrowserModel) {
        self.model = model
    }

    func attach(to webView: WKWebView) {
        mainWebView = webView
        webView.navigationDelegate = self
        webView.uiDelegate = self

        let refresh = UIRefreshControl()
        refresh.tintColor = .secondaryLabel
        refresh.addTarget(self, action: #selector(handleRefresh(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresh

        observations = [
            webView.observe(\.estimatedProgress, options: [.new]) { [weak self] webView, _ in
                self?.model.progress = webView.estimatedProgress
            },
            webView.observe(\.isLoading, options: [.new]) { [weak self] webView, _ in
                self?.model.isLoading = webView.isLoading
            },
            webView.observe(\.canGoBack, options: [.new]) { [weak self] webView, _ in
                self?.model.canGoBack = webView.canGoBack
            },
            webView.observe(\.canGoForward, options: [.new]) { [weak self] webView, _ in
                self?.model.canGoForward = webView.canGoForward
            },
        ]
    }

    /// Adds long-press-to-delete for chats. Must run before the web view is created.
    func installChatTools(in controller: WKUserContentController) {
        let script = WKUserScript(
            source: ChatTools.script,
            injectionTime: .atDocumentEnd,
            forMainFrameOnly: true,
            in: ChatTools.world
        )
        controller.addUserScript(script)
        controller.add(self, contentWorld: ChatTools.world, name: ChatTools.messageName)
    }

    @objc private func handleRefresh(_ sender: UIRefreshControl) {
        model.reload()
    }

    private func endRefreshing(_ webView: WKWebView) {
        webView.scrollView.refreshControl?.endRefreshing()
    }

    private func isMain(_ webView: WKWebView) -> Bool {
        webView === mainWebView
    }

    /// Cancelled loads and loads handed off to a download or media player are not errors.
    private func isIgnorable(_ error: Error) -> Bool {
        let error = error as NSError
        if error.domain == NSURLErrorDomain && error.code == NSURLErrorCancelled { return true }
        if error.domain == "WebKitErrorDomain" && (error.code == 102 || error.code == 204) { return true }
        return false
    }

    /// Shows an alert for the page. If nothing can show it, answers right away
    /// so the page never waits on an alert that will not appear.
    private func present(_ alert: UIAlertController, fallback: () -> Void) {
        guard let top = UIApplication.shared.topViewController, !top.isBeingDismissed else {
            fallback()
            return
        }
        top.present(alert, animated: true)
    }
}

// MARK: - Navigation

extension WebCoordinator: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }

        if navigationAction.shouldPerformDownload {
            decisionHandler(.download)
            return
        }

        // mailto:, tel:, App Store links and other apps open outside the app.
        let scheme = url.scheme?.lowercased() ?? ""
        let webSchemes = ["http", "https", "about", "blob", "data", "javascript", "file"]
        if !webSchemes.contains(scheme) {
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
            return
        }

        let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
        if isMain(webView), isMainFrame, navigationAction.navigationType == .linkActivated {
            if AppConfig.isDirectMedia(url) {
                decisionHandler(.download)
                return
            }
            // Links to other websites open in a Safari sheet instead of replacing the app.
            if ["http", "https"].contains(scheme), !AppConfig.isAppURL(url), !AppConfig.isAuthURL(url) {
                model.safariPage = IdentifiableURL(url: url)
                decisionHandler(.cancel)
                return
            }
        }

        decisionHandler(.allow)
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void
    ) {
        if let response = navigationResponse.response as? HTTPURLResponse,
           let disposition = response.value(forHTTPHeaderField: "Content-Disposition"),
           disposition.lowercased().hasPrefix("attachment") {
            decisionHandler(.download)
            return
        }
        decisionHandler(navigationResponse.canShowMIMEType ? .allow : .download)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        download.delegate = self
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if isMain(webView) { model.loadError = nil }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        endRefreshing(webView)
        if isMain(webView) { model.remember(webView.url) }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handle(error, in: webView)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handle(error, in: webView)
    }

    private func handle(_ error: Error, in webView: WKWebView) {
        endRefreshing(webView)
        guard isMain(webView), !isIgnorable(error) else { return }
        model.loadError = error.localizedDescription
    }

    /// iOS can kill a background web page to free memory. Bring it back.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }
}

// MARK: - Windows, alerts and permissions

extension WebCoordinator: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        let url = navigationAction.request.url

        // A pop-up asking for another pop-up: reuse the one already open.
        if !isMain(webView) {
            webView.load(navigationAction.request)
            return nil
        }

        // target="_blank" links to other websites go to a Safari sheet.
        if let url, ["http", "https"].contains(url.scheme?.lowercased() ?? ""),
           !AppConfig.isAppURL(url), !AppConfig.isAuthURL(url) {
            model.safariPage = IdentifiableURL(url: url)
            return nil
        }

        // Sign-in and other site pop-ups get a real window, so `window.opener` keeps working.
        let popup = WebViewFactory.make(configuration: configuration)
        popup.navigationDelegate = self
        popup.uiDelegate = self
        model.popup = PopupPage(webView: popup)
        return popup
    }

    func webViewDidClose(_ webView: WKWebView) {
        if let popup = model.popup, popup.webView === webView {
            model.closePopup()
        }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert) { completionHandler() }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert) { completionHandler(false) }
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in
            completionHandler(alert?.textFields?.first?.text)
        })
        present(alert) { completionHandler(nil) }
    }

    /// Camera and microphone requests from the site get the normal iOS prompt.
    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let isSite = AppConfig.appDomains.contains { origin.host == $0 || origin.host.hasSuffix("." + $0) }
        decisionHandler(isSite ? .prompt : .deny)
    }
}

// MARK: - Downloads

extension WebCoordinator: WKDownloadDelegate {
    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping (URL?) -> Void
    ) {
        let folder = FileManager.default.temporaryDirectory
            .appendingPathComponent("Downloads", isDirectory: true)
            .appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)

        let name = suggestedFilename.isEmpty ? "Higgsfield download" : suggestedFilename
        let destination = folder.appendingPathComponent(name)
        downloadDestinations[ObjectIdentifier(download)] = destination
        model.toast = "Downloading \(name)…"
        completionHandler(destination)
    }

    /// A finished download opens the share sheet: Save Image, Save Video, Save to Files, AirDrop.
    func downloadDidFinish(_ download: WKDownload) {
        guard let file = downloadDestinations.removeValue(forKey: ObjectIdentifier(download)) else { return }
        model.toast = nil
        model.sharedFile = IdentifiableURL(url: file)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        downloadDestinations.removeValue(forKey: ObjectIdentifier(download))
        model.toast = "Download failed: \(error.localizedDescription)"
    }
}

// MARK: - Long-press on a chat

extension WebCoordinator: WKScriptMessageHandler {
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == ChatTools.messageName,
              let webView = message.webView, isMain(webView),
              let body = message.body as? [String: Any],
              body["type"] as? String == "longPress",
              let href = body["href"] as? String,
              AppConfig.isAppURL(URL(string: href))
        else { return }

        let title = (body["title"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "this chat"
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        model.chatToDelete = ChatTarget(href: href, title: title)
    }
}

// MARK: - Helpers

extension UIApplication {
    /// The view controller on top of everything, for presenting alerts.
    var topViewController: UIViewController? {
        let scenes = connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.flatMap(\.windows).first { $0.isKeyWindow } ?? scenes.first?.windows.first
        var top = window?.rootViewController
        while let presented = top?.presentedViewController {
            top = presented
        }
        return top
    }
}
