import ActivityKit
import SwiftUI
import WidgetKit

private enum PepStepInk {
    static let navy = Color(red: 0.039, green: 0.145, blue: 0.251)
    static let steel = Color(red: 0.180, green: 0.353, blue: 0.533)
    static let pale = Color(red: 0.910, green: 0.945, blue: 0.969)
    static let muted = Color(red: 0.357, green: 0.420, blue: 0.486)
}

@available(iOS 16.1, *)
struct PepStepDayLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PepStepDayAttributes.self) { context in
            PepStepLockCard(state: context.state)
                .pepstepActivityBackground()
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    PepStepRing(progress: context.state.progress, size: 52, onDark: true)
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
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Text(context.state.workoutLine)
                            .lineLimit(1)
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color.white.opacity(0.9))
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } compactLeading: {
                PepStepRing(progress: context.state.progress, size: 22, onDark: true)
            } compactTrailing: {
                Text(context.state.compactLine)
                    .font(.caption.weight(.bold))
                    .foregroundStyle(Color.white)
            } minimal: {
                PepStepRing(progress: context.state.progress, size: 18, onDark: true)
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
                        .foregroundStyle(PepStepInk.navy)
                    Text(state.over ? "over" : "cal left")
                        .font(.system(size: 9, weight: .bold))
                        .foregroundStyle(PepStepInk.muted)
                }
            }
            VStack(alignment: .leading, spacing: 3) {
                Text("PepStep")
                    .font(.caption2.weight(.heavy))
                    .foregroundStyle(PepStepInk.steel)
                    .textCase(.uppercase)
                Text(state.calorieLine)
                    .font(.title3.weight(.heavy))
                    .foregroundStyle(PepStepInk.navy)
                    .minimumScaleFactor(0.7)
                    .lineLimit(1)
                Text(state.macroLine)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(PepStepInk.muted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
                Text(state.workoutLine)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(PepStepInk.navy)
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
    var onDark: Bool = false

    var body: some View {
        ZStack {
            Circle()
                .stroke(onDark ? Color.white.opacity(0.28) : PepStepInk.pale, lineWidth: max(2, size * 0.1))
            Circle()
                .trim(from: 0, to: min(1, max(0, progress)))
                .stroke(
                    onDark ? Color.white : PepStepInk.steel,
                    style: StrokeStyle(lineWidth: max(2, size * 0.1), lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
        }
        .frame(width: size, height: size)
    }
}

@available(iOS 16.1, *)
private extension View {
    @ViewBuilder
    func pepstepActivityBackground() -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(Color.white, for: .widget)
        } else {
            background(Color.white)
        }
    }
}
