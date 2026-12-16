import SwiftUI
import AVFoundation
import UIKit

@main
struct notaWriteApp: App {
    init() {
        Self.configureAudio()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .ignoresSafeArea()
                .statusBarHidden(false)
                .onAppear {
                    // A score on a music stand must not dim mid-piece.
                    UIApplication.shared.isIdleTimerDisabled = true
                }
                .onDisappear {
                    UIApplication.shared.isIdleTimerDisabled = false
                }
        }
    }

    /// `.playback` is what makes audio ignore the ring/silent switch and keep
    /// going in the background. Inside Safari a web app cannot ask for this,
    /// which is the single clearest thing the native shell buys.
    private static func configureAudio() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true, options: [])
        } catch {
            // Not fatal: playback still works through the default session.
            NSLog("notaWrite: could not configure the audio session - \(error.localizedDescription)")
        }
    }
}
