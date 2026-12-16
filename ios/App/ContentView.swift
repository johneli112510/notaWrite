import SwiftUI

struct ContentView: View {
    @State private var failure: String?
    @State private var reloadToken = 0

    var body: some View {
        ZStack {
            // Matches --chrome in app.css, so there is no white flash on launch.
            Color(red: 28 / 255, green: 27 / 255, blue: 26 / 255)
                .ignoresSafeArea()

            WebHost(reloadToken: $reloadToken) { message in
                failure = message
            }
            .ignoresSafeArea()
            .opacity(failure == nil ? 1 : 0)

            if let failure {
                FailureView(message: failure) {
                    self.failure = nil
                    reloadToken += 1
                }
            }
        }
        .preferredColorScheme(.dark)
    }
}

private struct FailureView: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: 14) {
            Text("Could not reach notaWrite")
                .font(.headline)
                .foregroundStyle(.white)

            Text(message)
                .font(.callout)
                .multilineTextAlignment(.center)
                .foregroundStyle(.white.opacity(0.7))

            Text("The first launch needs a connection. After that it works offline.")
                .font(.footnote)
                .multilineTextAlignment(.center)
                .foregroundStyle(.white.opacity(0.45))

            Button("Try again", action: retry)
                .buttonStyle(.borderedProminent)
                .padding(.top, 4)
        }
        .padding(32)
    }
}
