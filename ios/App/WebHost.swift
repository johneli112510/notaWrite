import SwiftUI
import WebKit

/// A thin native shell around the deployed notaWrite.
///
/// The app loads the live site rather than a bundled copy, so deploying to
/// Cloudflare updates the installed app too - no rebuild, no re-signing, no
/// reinstall. The app's own service worker caches everything on first launch,
/// so it keeps working with no network after that.
struct WebHost: UIViewRepresentable {
    /// The deployed app. Change this one line if the address changes.
    static let siteURL = URL(string: "https://notawrite.johneli112510.workers.dev")!

    @Binding var reloadToken: Int
    let onFailure: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onFailure: onFailure) }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        // Persistent store, so the service worker and localStorage survive relaunches.
        configuration.websiteDataStore = .default()

        // So the page can show which IPA this is, next to which web build it
        // loaded. CURRENT_PROJECT_VERSION is set by CI to the Actions run number.
        let info = Bundle.main.infoDictionary
        let build = (info?["CFBundleVersion"] as? String) ?? "?"
        let version = (info?["CFBundleShortVersionString"] as? String) ?? "?"
        configuration.userContentController.addUserScript(WKUserScript(
            source: "window.NOTAWRITE_NATIVE = { build: \"\(build)\", version: \"\(version)\" };",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.scrollView.bounces = false
        webView.scrollView.alwaysBounceVertical = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false

        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif

        context.coordinator.webView = webView
        webView.load(URLRequest(url: Self.siteURL))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        if context.coordinator.lastReloadToken != reloadToken {
            context.coordinator.lastReloadToken = reloadToken
            webView.load(URLRequest(url: Self.siteURL))
        }
    }

    final class Coordinator: NSObject, WKNavigationDelegate {
        weak var webView: WKWebView?
        var lastReloadToken = 0
        private let onFailure: (String) -> Void

        init(onFailure: @escaping (String) -> Void) {
            self.onFailure = onFailure
        }

        func webView(_ webView: WKWebView,
                     didFail navigation: WKNavigation!,
                     withError error: Error) {
            report(error)
        }

        func webView(_ webView: WKWebView,
                     didFailProvisionalNavigation navigation: WKNavigation!,
                     withError error: Error) {
            report(error)
        }

        private func report(_ error: Error) {
            // -999 is "a newer navigation replaced this one", which is normal.
            if (error as NSError).code == NSURLErrorCancelled { return }
            onFailure(error.localizedDescription)
        }

        /// Keep notaWrite itself in the app; send any other link to Safari.
        func webView(_ webView: WKWebView,
                     decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else {
                decisionHandler(.allow)
                return
            }

            if url.host == WebHost.siteURL.host {
                decisionHandler(.allow)
                return
            }

            if url.scheme == "http" || url.scheme == "https" {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }

            decisionHandler(.cancel)
        }
    }
}
