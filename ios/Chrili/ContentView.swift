import SwiftUI

// الشاشة الرئيسية: الموقع داخل التطبيق + شاشة تحميل + شاشة "لا يوجد اتصال"
struct ContentView: View {
    @StateObject private var state = WebState()

    // نفس ألوان الموقع (manifest.json)
    static let brandGreen = Color(red: 14/255, green: 77/255, blue: 58/255)   // #0E4D3A
    static let ivory = Color(red: 250/255, green: 246/255, blue: 238/255)

    var body: some View {
        ZStack {
            Self.brandGreen.ignoresSafeArea()

            ChriliWebView(state: state)
                .opacity(state.firstLoadDone ? 1 : 0)

            if !state.firstLoadDone && !state.offline {
                VStack(spacing: 16) {
                    Text("اشريلي")
                        .font(.system(size: 40, weight: .semibold))
                        .foregroundColor(Self.ivory)
                    Text("CHRILI")
                        .font(.system(size: 16, weight: .medium))
                        .tracking(4)
                        .foregroundColor(Self.ivory.opacity(0.8))
                    ProgressView()
                        .tint(Self.ivory)
                        .padding(.top, 8)
                }
            }

            if state.offline {
                VStack(spacing: 14) {
                    Image(systemName: "wifi.slash")
                        .font(.system(size: 40))
                    Text("لا يوجد اتصال بالإنترنت")
                        .font(.headline)
                    Text("Pas de connexion Internet")
                        .font(.subheadline)
                        .opacity(0.8)
                    Button {
                        state.reload()
                    } label: {
                        Text("إعادة المحاولة · Réessayer")
                            .padding(.horizontal, 22)
                            .padding(.vertical, 10)
                            .background(Self.ivory)
                            .foregroundColor(Self.brandGreen)
                            .clipShape(Capsule())
                    }
                    .padding(.top, 6)
                }
                .foregroundColor(Self.ivory)
                .padding()
            }
        }
    }
}
