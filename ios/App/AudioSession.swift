import AVFoundation
import UIKit

/// Keeps the app's audio session in a state where Web Audio can be heard.
///
/// Three things go wrong otherwise, and all three look identical from the
/// outside - the Play button works and nothing comes out:
///
/// 1. `setActive(true)` at launch can throw, because the app is not active yet.
///    If that throw is swallowed the category never takes effect, the session
///    stays ambient, and the hardware mute switch silences the app while Safari
///    on the same iPad still plays.
/// 2. A phone call, an alarm or another app taking the session deactivates ours,
///    and nothing reactivates it.
/// 3. Unplugging headphones can suspend output until the session is reasserted.
///
/// So the category is set once, activation is retried whenever the app becomes
/// active, and interruptions and route changes are answered.
final class AudioSession {
    static let shared = AudioSession()

    private let session = AVAudioSession.sharedInstance()
    private(set) var lastError: String?

    private init() {}

    /// Called once at launch. Setting the category does not need an active app;
    /// activating it does, which is why that part waits.
    func configure() {
        do {
            // .playback is what makes audio ignore the ring/silent switch. Inside
            // Safari a web app cannot ask for this, and it is the clearest thing
            // the native shell buys.
            try session.setCategory(.playback, mode: .default, options: [])
        } catch {
            lastError = error.localizedDescription
            NSLog("notaWrite: could not set the audio category - \(error.localizedDescription)")
        }

        let centre = NotificationCenter.default
        centre.addObserver(self, selector: #selector(handleInterruption),
                           name: AVAudioSession.interruptionNotification, object: session)
        centre.addObserver(self, selector: #selector(handleRouteChange),
                           name: AVAudioSession.routeChangeNotification, object: session)
    }

    /// Safe to call as often as you like; activating an active session is a
    /// no-op. Called every time the app comes to the foreground.
    func activate() {
        do {
            try session.setActive(true, options: [])
            lastError = nil
        } catch {
            lastError = error.localizedDescription
            NSLog("notaWrite: could not activate the audio session - \(error.localizedDescription)")
        }
    }

    @objc private func handleInterruption(_ note: Notification) {
        guard
            let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
            let type = AVAudioSession.InterruptionType(rawValue: raw)
        else { return }

        // Nothing to do when it begins: iOS has already taken the session.
        if type == .ended { activate() }
    }

    @objc private func handleRouteChange(_ note: Notification) {
        guard
            let raw = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
            let reason = AVAudioSession.RouteChangeReason(rawValue: raw)
        else { return }

        // Headphones pulled out, or a device appeared: reassert, or output can
        // stay suspended.
        if reason == .oldDeviceUnavailable || reason == .newDeviceAvailable { activate() }
    }
}
