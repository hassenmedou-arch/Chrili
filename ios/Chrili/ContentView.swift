import SwiftUI

// الشاشة الرئيسية: الموقع داخل التطبيق + شاشة تحميل + شاشة "لا يوجد اتصال"
struct ContentView: View {
    @StateObject private var state = WebState()

    // نفس ألوان الموقع بعد التصميم الجديد (index.html)
    static let brandGreen = Color(red: 18/255, green: 61/255, blue: 51/255)    // #123D33
    static let ivory = Color(red: 247/255, green: 243/255, blue: 234/255)      // #F7F3EA
    static let gold = Color(red: 227/255, green: 163/255, blue: 59/255)        // #E3A33B

    var body: some View {
        ZStack {
            // قبل التحميل: أخضر اشريلي. بعده: نفس لون خلفية الموقع حول شريط الحالة والأسفل
            (state.firstLoadDone && !state.offline ? Self.ivory : Self.brandGreen)
                .ignoresSafeArea()

            ChriliWebView(state: state)
                .opacity(state.firstLoadDone ? 1 : 0)

            if !state.firstLoadDone && !state.offline {
                VStack(spacing: 12) {
                    Text("اشريلي")
                        .font(.system(size: 40, weight: .semibold))
                        .foregroundColor(Self.ivory)
                    Text("CHRILI")
                        .font(.system(size: 15, weight: .medium))
                        .tracking(3)
                        .foregroundColor(Self.gold)
                    ProgressView()
                        .tint(Self.ivory)
                        .padding(.top, 12)
                }
            }

            if state.offline {
                VStack(spacing: 12) {
                    Image(systemName: "wifi.slash")
                        .font(.system(size: 40, weight: .light))
                    Text(L.t("لا يوجد اتصال بالإنترنت", "Pas de connexion Internet"))
                        .font(.headline)
                    Text(L.t("تأكّد من الاتصال ثم أعد المحاولة", "Vérifiez la connexion puis réessayez"))
                        .font(.subheadline)
                        .opacity(0.8)
                    Button {
                        state.reload()
                    } label: {
                        Text(L.t("إعادة المحاولة", "Réessayer"))
                            .font(.system(size: 16, weight: .medium))
                            .padding(.horizontal, 24)
                            .padding(.vertical, 12)
                            .background(Self.ivory)
                            .foregroundColor(Self.brandGreen)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                    .padding(.top, 8)
                }
                .multilineTextAlignment(.center)
                .foregroundColor(Self.ivory)
                .padding()
            }
        }
        .environment(\.layoutDirection, L.isFrench ? .leftToRight : .rightToLeft)
        .preferredColorScheme(.light)   // نصوص شريط الحالة داكنة فوق الخلفية العاجية
    }
}
