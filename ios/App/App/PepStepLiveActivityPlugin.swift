import Foundation
import Capacitor

#if canImport(ActivityKit)
import ActivityKit
#endif

@objc(PepStepLiveActivityPlugin)
public class PepStepLiveActivityPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PepStepLiveActivityPlugin"
    public let jsName = "PepStepLiveActivity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "update", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "status", returnType: CAPPluginReturnPromise),
    ]

    @objc func start(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.resolve(Self.unsupported())
            return
        }
        Task { @MainActor in
            let result = await PepStepDayController.shared.upsert(call: call, preferUpdate: false)
            call.resolve(result)
        }
    }

    @objc func update(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.resolve(Self.unsupported())
            return
        }
        Task { @MainActor in
            let result = await PepStepDayController.shared.upsert(call: call, preferUpdate: true)
            call.resolve(result)
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.resolve(Self.unsupported())
            return
        }
        Task { @MainActor in
            await PepStepDayController.shared.endAll()
            call.resolve(["supported": true, "running": false])
        }
    }

    @objc func status(_ call: CAPPluginCall) {
        guard #available(iOS 16.1, *) else {
            call.resolve(Self.unsupported())
            return
        }
        Task { @MainActor in
            call.resolve(PepStepDayController.shared.status())
        }
    }

    private static func unsupported() -> [String: Any] {
        [
            "supported": false,
            "running": false,
            "day": "",
            "activitiesEnabled": false,
        ]
    }
}

#if canImport(ActivityKit)
@available(iOS 16.1, *)
@MainActor
final class PepStepDayController {
    static let shared = PepStepDayController()
    private var endTask: Task<Void, Never>?

    func status() -> [String: Any] {
        let enabled = ActivityAuthorizationInfo().areActivitiesEnabled
        let current = Activity<PepStepDayAttributes>.activities.first
        return [
            "supported": true,
            "running": current != nil,
            "day": current.map { Self.state(of: $0).day } ?? "",
            "activitiesEnabled": enabled,
        ]
    }

    func upsert(call: CAPPluginCall, preferUpdate: Bool) async -> [String: Any] {
        let enabled = ActivityAuthorizationInfo().areActivitiesEnabled
        guard enabled else {
            return ["supported": true, "running": false, "started": false, "activitiesEnabled": false, "day": ""]
        }
        let state = Self.contentState(from: call)
        let stale = Date(timeIntervalSince1970: call.getDouble("dismissAt", 0) / 1000)
        if stale.timeIntervalSinceNow <= 0 {
            await endAll()
            return ["supported": true, "running": false, "started": false, "activitiesEnabled": true, "day": state.day]
        }
        let existing = Activity<PepStepDayAttributes>.activities
        do {
            if preferUpdate, let activity = existing.first {
                for extra in existing.dropFirst() {
                    await Self.finish(extra, state: state)
                }
                try await Self.applyUpdate(activity, state: state, stale: stale)
            } else {
                for activity in existing {
                    await Self.finish(activity, state: state)
                }
                try Self.request(state: state, stale: stale)
            }
            armEnd(at: stale)
            return ["supported": true, "running": true, "started": true, "activitiesEnabled": true, "day": state.day]
        } catch {
            return ["supported": true, "running": false, "started": false, "activitiesEnabled": true, "day": state.day]
        }
    }

    func endAll() async {
        endTask?.cancel()
        endTask = nil
        let existing = Activity<PepStepDayAttributes>.activities
        for activity in existing {
            await Self.finish(activity, state: Self.state(of: activity))
        }
    }

    private func armEnd(at date: Date) {
        endTask?.cancel()
        let delay = date.timeIntervalSinceNow
        guard delay > 0 else { return }
        endTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            if Task.isCancelled { return }
            await self?.endAll()
        }
    }

    private static func state(of activity: Activity<PepStepDayAttributes>) -> PepStepDayAttributes.ContentState {
        if #available(iOS 16.2, *) {
            return activity.content.state
        }
        return activity.contentState
    }

    private static func contentState(from call: CAPPluginCall) -> PepStepDayAttributes.ContentState {
        let progress = min(1, max(0, call.getDouble("progress", 0)))
        return PepStepDayAttributes.ContentState(
            caloriesLeft: call.getInt("caloriesLeft", 0),
            proteinLeft: call.getInt("proteinLeft", 0),
            carbsLeft: call.getInt("carbsLeft", 0),
            fatLeft: call.getInt("fatLeft", 0),
            progress: progress,
            over: call.getBool("over", false),
            day: call.getString("day") ?? "",
            calorieLine: call.getString("calorieLine") ?? "",
            proteinLine: call.getString("proteinLine") ?? "",
            macroLine: call.getString("macroLine") ?? "",
            workoutState: call.getString("workoutState") ?? "not-logged",
            workoutLine: call.getString("workoutLine") ?? "",
            compactLine: call.getString("compactLine") ?? ""
        )
    }

    private static func request(state: PepStepDayAttributes.ContentState, stale: Date) throws {
        let attributes = PepStepDayAttributes(name: "PepStep")
        if #available(iOS 16.2, *) {
            let content = ActivityContent(state: state, staleDate: stale)
            _ = try Activity.request(attributes: attributes, content: content, pushType: nil)
        } else {
            _ = try Activity.request(attributes: attributes, contentState: state, pushType: nil)
        }
    }

    private static func applyUpdate(
        _ activity: Activity<PepStepDayAttributes>,
        state: PepStepDayAttributes.ContentState,
        stale: Date
    ) async throws {
        if #available(iOS 16.2, *) {
            await activity.update(ActivityContent(state: state, staleDate: stale))
        } else {
            await activity.update(using: state)
        }
    }

    private static func finish(
        _ activity: Activity<PepStepDayAttributes>,
        state: PepStepDayAttributes.ContentState
    ) async {
        if #available(iOS 16.2, *) {
            let content = ActivityContent(state: state, staleDate: Date())
            await activity.end(content, dismissalPolicy: .immediate)
        } else {
            await activity.end(using: state, dismissalPolicy: .immediate)
        }
    }
}
#endif
