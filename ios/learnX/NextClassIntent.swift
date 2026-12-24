import AppIntents
import Foundation
// ExpoModulesProvider imports it as `internal`, and Swift rejects mixed implicit levels.
internal import LearnXShortcuts

/// Says which class is on now and which one is next, and when and where, or which ones where several overlap or start
/// together. From the timetable the app last loaded, so it answers right away and offline. The app saves this week's
/// and next week's classes.
struct NextClassIntent: AppIntent {
  static let title: LocalizedStringResource = "Next Class"
  static let description = IntentDescription("Tells you when and where your next class is.")

  func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
    let now = Date.now
    return answer(Self.sentence(for: UpcomingClasses.load(at: now), now: now))
  }

  /// `classes` are the ones not over at `now`, earliest first.
  static func sentence(for classes: [UpcomingClass], now: Date) -> String {
    let current = classes.filter { $0.start <= now }
    let nextStart = classes.first { $0.start > now }?.start
    let next = classes.filter { $0.start == nextStart }

    let locale = answerLocale
    let timeFormatter = DateFormatter()
    timeFormatter.locale = locale
    timeFormatter.dateStyle = .none
    timeFormatter.timeStyle = .short
    // "today at 1:30 PM", "tomorrow at 8:00 AM", or the date for later days.
    let dateFormatter = DateFormatter()
    dateFormatter.locale = locale
    dateFormatter.dateStyle = .medium
    dateFormatter.timeStyle = .short
    dateFormatter.doesRelativeDateFormatting = true
    dateFormatter.formattingContext = .middleOfSentence

    // They can end apart, so each has a sentence of its own.
    var sentences = current.map {
      String(localized: "You're in \($0.courseName) until \(timeFormatter.string(from: $0.end)).")
    }
    if let first = next.first {
      let when = dateFormatter.string(from: first.start)
      if next.count > 1 {
        let listFormatter = ListFormatter()
        listFormatter.locale = locale
        let names = next.map {
          $0.location.isEmpty ? $0.courseName : String(localized: "\($0.courseName) in \($0.location)")
        }
        let list = listFormatter.string(from: names) ?? names.joined(separator: ", ")
        sentences.append(String(localized: "Your next classes are \(list), \(when)."))
      } else {
        sentences.append(
          first.location.isEmpty
            ? String(localized: "Your next class is \(first.courseName), \(when).")
            : String(localized: "Your next class is \(first.courseName), \(when), in \(first.location).")
        )
      }
    } else if current.isEmpty {
      sentences.append(String(localized: "You have no classes this week or next."))
    }
    return sentences.joined(separator: String(localized: "sentence separator", defaultValue: " "))
  }
}
