import WidgetKit
import SwiftUI
internal import ExpoWidgets

@main
struct LearnXWidgets: WidgetBundle {
  var body: some Widget {
    Deadlines()
    UpNext()
    // Every Live Activity: its layout goes by the name it was scheduled with (src/widgets/ClassActivity.tsx).
    WidgetLiveActivity()
  }
}
