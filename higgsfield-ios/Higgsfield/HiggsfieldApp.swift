import SwiftUI

@main
struct HiggsfieldApp: App {
    @State private var model = BrowserModel()

    var body: some Scene {
        WindowGroup {
            ContentView(model: model)
        }
        .commands {
            // Keyboard shortcuts for iPad with a hardware keyboard.
            CommandGroup(replacing: .toolbar) {
                Button("Reload") { model.reload() }
                    .keyboardShortcut("r")
                Button("Back") { model.goBack() }
                    .keyboardShortcut("[")
                    .disabled(!model.canGoBack)
                Button("Forward") { model.goForward() }
                    .keyboardShortcut("]")
                    .disabled(!model.canGoForward)
                Button("Home") { model.goHome() }
                    .keyboardShortcut("h", modifiers: [.command, .shift])
            }
        }
    }
}
