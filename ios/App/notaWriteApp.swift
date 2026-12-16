import SwiftUI
import UIKit

@main
struct notaWriteApp: App {
    @Environment(\.scenePhase) private var scenePhase

    init() {
        // The category can be set this early; activating it cannot, so that
        // waits for the scene to become active. See AudioSession.swift.
        AudioSession.shared.configure()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .ignoresSafeArea()
                .statusBarHidden(false)
                .onAppear {
                    AudioSession.shared.activate()
                    // A score on a music stand must not dim mid-piece.
                    UIApplication.shared.isIdleTimerDisabled = true
                }
                .onDisappear {
                    UIApplication.shared.isIdleTimerDisabled = false
                }
        }
        .onChange(of: scenePhase) { phase in
            // Every return to the foreground reasserts the session, because
            // anything that took it while we were away left it deactivated.
            if phase == .active { AudioSession.shared.activate() }
        }
    }
}
