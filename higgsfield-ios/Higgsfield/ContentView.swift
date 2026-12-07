import SwiftUI

struct ContentView: View {
    @Bindable var model: BrowserModel

    var body: some View {
        ZStack(alignment: .top) {
            Color(uiColor: AppConfig.backgroundColor)
                .ignoresSafeArea()

            WebView(model: model)
                .ignoresSafeArea(.container, edges: .bottom)

            if model.isLoading && model.progress < 1 {
                ProgressView(value: model.progress)
                    .progressViewStyle(.linear)
                    .tint(.accentColor)
                    .frame(height: 2)
                    .transition(.opacity)
            }

            if let message = model.loadError {
                LoadErrorView(
                    message: message,
                    retry: { model.reload() },
                    goHome: { model.goHome() }
                )
                .transition(.opacity)
            }
        }
        .animation(.easeOut(duration: 0.2), value: model.isLoading)
        .animation(.easeOut(duration: 0.2), value: model.loadError)
        .overlay(alignment: .bottom) {
            if let toast = model.toast {
                ToastView(text: toast)
                    .padding(.bottom, 24)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.spring(duration: 0.3), value: model.toast)
        .task(id: model.toast) {
            guard model.toast != nil else { return }
            // A newer toast cancels this task; leave that one on screen.
            do { try await Task.sleep(for: .seconds(3)) } catch { return }
            model.toast = nil
        }
        .confirmationDialog(
            model.chatToDelete.map { "Delete “\($0.title)”?" } ?? "Delete Chat?",
            isPresented: Binding(
                get: { model.chatToDelete != nil },
                set: { if !$0 { model.chatToDelete = nil } }
            ),
            titleVisibility: .visible,
            presenting: model.chatToDelete
        ) { chat in
            Button("Delete Chat", role: .destructive) { model.deleteChat(chat) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("This deletes the chat from your Higgsfield account.")
        }
        .sheet(item: $model.popup) { page in
            PopupSheet(page: page, done: { model.closePopup() })
                .onDisappear { model.popupDidDisappear(lastURL: page.webView.url) }
        }
        .sheet(item: $model.safariPage) { page in
            SafariView(url: page.url) { model.safariPage = nil }
                .ignoresSafeArea()
        }
        .sheet(item: $model.sharedFile) { file in
            ShareSheet(items: [file.url])
                .presentationDetents([.medium, .large])
                .ignoresSafeArea()
        }
    }
}

/// Shown when the site can't load, for example with no connection.
struct LoadErrorView: View {
    let message: String
    let retry: () -> Void
    let goHome: () -> Void

    var body: some View {
        ContentUnavailableView {
            Label("Can't Reach Higgsfield", systemImage: "wifi.exclamationmark")
        } description: {
            Text(message)
        } actions: {
            Button("Try Again", action: retry)
                .buttonStyle(.borderedProminent)
            Button("Go to Home Page", action: goHome)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(uiColor: AppConfig.backgroundColor))
    }
}

/// A small status message at the bottom of the screen.
struct ToastView: View {
    let text: String

    var body: some View {
        Text(text)
            .font(.subheadline.weight(.medium))
            .lineLimit(2)
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(.regularMaterial, in: Capsule())
            .shadow(color: .black.opacity(0.25), radius: 12, y: 4)
            .padding(.horizontal, 24)
    }
}

/// A window the site opened, such as "Sign in with Google".
struct PopupSheet: View {
    let page: PopupPage
    let done: () -> Void

    var body: some View {
        NavigationStack {
            ExistingWebView(webView: page.webView)
                .ignoresSafeArea(.container, edges: .bottom)
                .navigationTitle(page.host)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done", action: done)
                    }
                }
        }
    }
}

#Preview {
    ContentView(model: BrowserModel())
}
