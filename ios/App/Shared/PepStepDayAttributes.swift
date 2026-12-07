import Foundation

#if canImport(ActivityKit)
import ActivityKit

/// Shared by the app and the PepStepWidgets extension.
/// Both targets compile this file so ActivityKit can match the attributes by name.
/// Live Activities require iOS 16.1. Older systems never reference this type.
@available(iOS 16.1, *)
public struct PepStepDayAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var caloriesLeft: Int
        public var proteinLeft: Int
        public var progress: Double
        public var over: Bool
        public var day: String
        public var calorieLine: String
        public var proteinLine: String
        public var compactLine: String

        public init(
            caloriesLeft: Int,
            proteinLeft: Int,
            progress: Double,
            over: Bool,
            day: String,
            calorieLine: String,
            proteinLine: String,
            compactLine: String
        ) {
            self.caloriesLeft = caloriesLeft
            self.proteinLeft = proteinLeft
            self.progress = progress
            self.over = over
            self.day = day
            self.calorieLine = calorieLine
            self.proteinLine = proteinLine
            self.compactLine = compactLine
        }
    }

    public var name: String

    public init(name: String) {
        self.name = name
    }
}
#endif
