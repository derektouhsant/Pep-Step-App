import ActivityKit
import SwiftUI
import WidgetKit

/// Explicit brand colors. Live Activities must not use semantic .primary/.secondary,
/// which flip in dark mode and hide navy text on the system black platter.
private enum PepStepInk {
    /// App --navy. Lock-screen card background.
    static let navy = Color(hex: 0x0A2540)
    /// App --light. Ring progress and the PEPSTEP label on navy.
    static let accent = Color(hex: 0xA8C5DB)
    /// App --pale. Macros, workout line, and the small "cal left" caption.
    static let secondary = Color(hex: 0xE8F1F7)
    static let white = Color(hex: 0xFFFFFF)
    /// Checkmark only. PepStep has no green token; this stays light on navy.
    static let check = Color(hex: 0x7DCEA0)
}

private extension Color {
    init(hex: UInt32) {
        self.init(
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255
        )
    }
}

@available(iOS 16.1, *)
struct PepStepDayLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PepStepDayAttributes.self) { context in
            PepStepLockCard(state: context.state)
                .activityBackgroundTint(PepStepInk.navy)
                .activitySystemActionForegroundColor(PepStepInk.white)
                .pepstepActivityBackground()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    PepStepRing(progress: context.state.progress, size: 52)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.state.calorieLine)
                        .font(.headline.weight(.heavy))
                        .foregroundStyle(Color.white)
                        .multilineTextAlignment(.trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.state.macroLine)
                            .foregroundStyle(PepStepInk.secondary)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        workoutLine(context.state.workoutLine)
                            .lineLimit(1)
                    }
                    .font(.caption.weight(.semibold))
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } compactLeading: {
                PepStepRing(progress: context.state.progress, size: 22)
            } compactTrailing: {
                Text(context.state.compactLine)
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Color.white)
            } minimal: {
                PepStepRing(progress: context.state.progress, size: 18)
            }
        }
    }
}

@available(iOS 16.1, *)
private struct PepStepLockCard: View {
    let state: PepStepDayAttributes.ContentState

    var body: some View {
        HStack(alignment: .center, spacing: 14) {
            ZStack {
                PepStepRing(progress: state.progress, size: 78)
                VStack(spacing: 0) {
                    Text(formatted(state.caloriesLeft))
                        .font(.system(size: 18, weight: .heavy))
                        .foregroundStyle(PepStepInk.white)
                    Text(state.over ? "over" : "cal left")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(PepStepInk.secondary)
                }
            }
            VStack(alignment: .leading, spacing: 3) {
                Text("PepStep")
                    .font(.caption2.weight(.heavy))
                    .foregroundStyle(PepStepInk.accent)
                    .textCase(.uppercase)
                Text(state.calorieLine)
                    .font(.title3.weight(.heavy))
                    .foregroundStyle(PepStepInk.white)
                    .minimumScaleFactor(0.7)
                    .lineLimit(1)
                Text(state.macroLine)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(PepStepInk.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
                workoutLine(state.workoutLine)
                    .font(.caption.weight(.semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
            }
            Spacer(minLength: 0)
        }
        .padding(14)
    }

    private func formatted(_ value: Int) -> String {
        let number = abs(value)
        let formatter = NumberFormatter()
        formatter.numberStyle = .decimal
        return formatter.string(from: NSNumber(value: number)) ?? "\(number)"
    }
}

@available(iOS 16.1, *)
private struct PepStepRing: View {
    var progress: Double
    var size: CGFloat

    var body: some View {
        ZStack {
            Circle()
                .stroke(Color.white.opacity(0.35), lineWidth: max(2, size * 0.1))
            Circle()
                .trim(from: 0, to: min(1, max(0, progress)))
                .stroke(
                    PepStepInk.accent,
                    style: StrokeStyle(lineWidth: max(2, size * 0.1), lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
        }
        .frame(width: size, height: size)
    }
}

@available(iOS 16.1, *)
private func workoutLine(_ line: String) -> Text {
    guard let mark = line.range(of: "✓") else {
        return Text(line).foregroundColor(PepStepInk.secondary)
    }
    let before = String(line[..<mark.lowerBound])
    let after = String(line[mark.upperBound...])
    return Text(before).foregroundColor(PepStepInk.secondary)
        + Text("✓").foregroundColor(PepStepInk.check)
        + Text(after).foregroundColor(PepStepInk.secondary)
}

@available(iOS 16.1, *)
private extension View {
    @ViewBuilder
    func pepstepActivityBackground() -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(PepStepInk.navy, for: .widget)
        } else {
            background(PepStepInk.navy)
        }
    }
}
