import SwiftUI
import WebKit

// عنوان التطبيق على الإنترنت (نفس الموقع الذي يفتحه تطبيق أندرويد)
let chriliHome = URL(string: "https://chrili.pages.dev/")!

// المواقع التي تبقى داخل التطبيق. كل رابط آخر (واتساب، الهاتف، تطبيقات البنوك...) يفتح خارج التطبيق.
let internalHosts: Set<String> = ["chrili.pages.dev", "soutfsbptogvhcjutdxo.supabase.co"]

// لغة النصوص الأصلية (شاشة عدم الاتصال، النوافذ) تتبع لغة الموقع: زر FR / ع يحفظها في localStorage باسم chrili_lang
enum L {
    static var isFrench: Bool { UserDefaults.standard.string(forKey: "chrili_lang") == "fr" }
    static func t(_ ar: String, _ fr: String) -> String { isFrench ? fr : ar }
}

final class WebState: ObservableObject {
    @Published var firstLoadDone = false
    @Published var offline = false
    weak var webView: WKWebView?

    func reload() {
        offline = false
        if let wv = webView {
            if wv.url == nil { wv.load(URLRequest(url: chriliHome)) } else { wv.reload() }
        }
    }
}

struct ChriliWebView: UIViewRepresentable {
    @ObservedObject var state: WebState

    func makeCoordinator() -> Coordinator { Coordinator(state: state) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()          // يحفظ تسجيل الدخول والسلة بين الجلسات
        config.allowsInlineMediaPlayback = true
        config.applicationNameForUserAgent = "ChriliIOS/1.1"   // ليعرف الموقع أنه داخل تطبيق iOS

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true      // السحب من الحافة للرجوع
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 247/255, green: 243/255, blue: 234/255, alpha: 1)   // #F7F3EA
        webView.scrollView.backgroundColor = webView.backgroundColor
        webView.scrollView.bounces = true
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }   // للفحص من Safari على الـ Mac
        #endif

        // السحب للأسفل لتحديث الصفحة
        let refresh = UIRefreshControl()
        refresh.addTarget(context.coordinator, action: #selector(Coordinator.pulledToRefresh(_:)), for: .valueChanged)
        webView.scrollView.refreshControl = refresh

        state.webView = webView
        webView.load(URLRequest(url: chriliHome))
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let state: WebState
        init(state: WebState) { self.state = state }

        @objc func pulledToRefresh(_ sender: UIRefreshControl) {
            state.webView?.reload()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { sender.endRefreshing() }
        }

        private func isInternal(_ url: URL) -> Bool {
            guard let scheme = url.scheme?.lowercased() else { return false }
            if scheme == "about" || scheme == "blob" || scheme == "data" { return true }
            guard scheme == "https", let host = url.host?.lowercased() else { return false }
            return internalHosts.contains(host)
        }

        // روابط داخلية تبقى في التطبيق، والباقي يفتح في التطبيق المناسب (واتساب، الهاتف، Safari...)
        func webView(_ webView: WKWebView,
                     decidePolicyFor navigationAction: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = navigationAction.request.url else { return decisionHandler(.cancel) }
            // الإطارات الداخلية (iframe) داخل الصفحة لا نغيّرها
            let isMainFrame = navigationAction.targetFrame?.isMainFrame ?? true
            if !isMainFrame || isInternal(url) {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                UIApplication.shared.open(url)
            }
        }

        // الروابط التي تفتح نافذة جديدة (target=_blank أو window.open)
        func webView(_ webView: WKWebView,
                     createWebViewWith configuration: WKWebViewConfiguration,
                     for navigationAction: WKNavigationAction,
                     windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = navigationAction.request.url {
                if isInternal(url) { webView.load(URLRequest(url: url)) }
                else { UIApplication.shared.open(url) }
            }
            return nil
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            state.offline = false
            state.firstLoadDone = true
            // نقرأ لغة الموقع حتى تكون رسائل التطبيق بنفس اللغة
            webView.evaluateJavaScript("localStorage.getItem('chrili_lang')") { value, _ in
                UserDefaults.standard.set((value as? String) == "fr" ? "fr" : "ar", forKey: "chrili_lang")
            }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            handle(error)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handle(error)
        }

        private func handle(_ error: Error) {
            let code = (error as NSError).code
            if code == NSURLErrorCancelled { return }   // ليس خطأ حقيقياً (رابط خارجي أو تحديث)
            if [NSURLErrorNotConnectedToInternet, NSURLErrorNetworkConnectionLost,
                NSURLErrorTimedOut, NSURLErrorCannotFindHost, NSURLErrorCannotConnectToHost].contains(code) {
                state.offline = true
            }
        }

        // إذا توقفت صفحة الموقع (نفاد الذاكرة)، نعيد تحميلها بدل شاشة بيضاء
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }

        // رسائل alert / confirm / prompt من الموقع تظهر كنوافذ iOS
        private func topController() -> UIViewController? {
            let scene = UIApplication.shared.connectedScenes.first { $0.activationState == .foregroundActive } as? UIWindowScene
            var top = scene?.windows.first { $0.isKeyWindow }?.rootViewController
            while let presented = top?.presentedViewController { top = presented }
            return top
        }

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: L.t("حسناً", "OK"), style: .default) { _ in completionHandler() })
            guard let top = topController() else { return completionHandler() }
            top.present(alert, animated: true)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: L.t("إلغاء", "Annuler"), style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: L.t("تأكيد", "Confirmer"), style: .default) { _ in completionHandler(true) })
            guard let top = topController() else { return completionHandler(false) }
            top.present(alert, animated: true)
        }

        func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
                     defaultText: String?, initiatedByFrame frame: WKFrameInfo,
                     completionHandler: @escaping (String?) -> Void) {
            let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
            alert.addTextField { $0.text = defaultText }
            alert.addAction(UIAlertAction(title: L.t("إلغاء", "Annuler"), style: .cancel) { _ in completionHandler(nil) })
            alert.addAction(UIAlertAction(title: L.t("تأكيد", "Confirmer"), style: .default) { _ in completionHandler(alert.textFields?.first?.text) })
            guard let top = topController() else { return completionHandler(nil) }
            top.present(alert, animated: true)
        }
    }
}
