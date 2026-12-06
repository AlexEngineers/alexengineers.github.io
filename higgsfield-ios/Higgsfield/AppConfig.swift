import UIKit

/// Everything that decides which site the app wraps and how links behave.
/// Change `homeURL` to wrap a different site.
enum AppConfig {
    static let homeURL = URL(string: "https://higgsfield.ai/")!

    /// Pages on these domains (and their subdomains) stay inside the app.
    static let appDomains = ["higgsfield.ai"]

    /// Sign-in providers. Their pages and pop-ups also stay inside the app,
    /// so the login cookie lands in the app's own web storage.
    static let authDomains = [
        "google.com", "accounts.google.com", "gstatic.com",
        "apple.com", "appleid.apple.com",
        "microsoftonline.com", "live.com",
        "discord.com", "github.com",
        "facebook.com", "x.com", "twitter.com",
        "clerk.com", "clerk.accounts.dev", "auth0.com", "stripe.com",
    ]

    /// Background shown behind the page and on the launch screen.
    static let backgroundColor = UIColor(named: "LaunchBackground") ?? .black

    static let lastURLKey = "lastVisitedURL"

    static func isAppURL(_ url: URL?) -> Bool { matches(url, appDomains) }
    static func isAuthURL(_ url: URL?) -> Bool { matches(url, authDomains) }

    /// Direct links to media files are saved instead of opened.
    static func isDirectMedia(_ url: URL) -> Bool {
        ["mp4", "mov", "m4v", "webm", "png", "jpg", "jpeg", "webp", "gif", "zip"]
            .contains(url.pathExtension.lowercased())
    }

    /// Makes the web view identify like Safari, so sites (and Google sign-in)
    /// treat it as a real browser instead of an embedded web view.
    @MainActor static var safariUserAgentSuffix: String {
        let major = ProcessInfo.processInfo.operatingSystemVersion.majorVersion
        if UIDevice.current.userInterfaceIdiom == .pad {
            // iPad loads the desktop site, like Safari does, so use the Mac form.
            return "Version/\(major).0 Safari/605.1.15"
        }
        return "Version/\(major).0 Mobile/15E148 Safari/604.1"
    }

    private static func matches(_ url: URL?, _ domains: [String]) -> Bool {
        guard let host = url?.host?.lowercased() else { return false }
        return domains.contains { host == $0 || host.hasSuffix("." + $0) }
    }
}
