import UIKit

@main
@MainActor
struct FixtureMain {
    static func main() {
        _ = UIApplicationMain(
            CommandLine.argc,
            CommandLine.unsafeArgv,
            nil,
            NSStringFromClass(AppDelegate.self)
        )
    }
}

final class AppDelegate: UIResponder, UIApplicationDelegate {}

// The fixture is built with swiftc, so its plist uses a stable Objective-C name.
@objc(FixtureSceneDelegate)
final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        self.window = window
        window.rootViewController = FixtureViewController()
        window.makeKeyAndVisible()
    }
}

final class FixtureViewController: UIViewController {
    private let textField = UITextField()
    private let submitButton = UIButton(type: .system)
    private let statusLabel = UILabel()
    private let scrollView = UIScrollView()
    private let scrollStack = UIStackView()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        view.accessibilityIdentifier = "fixture.root"

        textField.translatesAutoresizingMaskIntoConstraints = false
        textField.borderStyle = .roundedRect
        textField.placeholder = "Enter text"
        textField.accessibilityIdentifier = "fixture.textfield"
        textField.accessibilityLabel = "Fixture text field"
        textField.autocapitalizationType = .none
        textField.autocorrectionType = .no
        textField.spellCheckingType = .no
        textField.returnKeyType = .done
        textField.clearButtonMode = .whileEditing

        submitButton.translatesAutoresizingMaskIntoConstraints = false
        submitButton.setTitle("Submit", for: .normal)
        submitButton.accessibilityIdentifier = "fixture.submit"
        submitButton.accessibilityLabel = "Submit"
        submitButton.addTarget(self, action: #selector(submitTapped), for: .touchUpInside)

        statusLabel.translatesAutoresizingMaskIntoConstraints = false
        statusLabel.text = "idle"
        statusLabel.numberOfLines = 0
        statusLabel.accessibilityIdentifier = "fixture.status"

        scrollView.translatesAutoresizingMaskIntoConstraints = false
        scrollView.accessibilityIdentifier = "fixture.scroll"
        scrollView.alwaysBounceVertical = true
        scrollView.keyboardDismissMode = .onDrag
        scrollView.setContentHuggingPriority(.defaultLow, for: .vertical)

        scrollStack.translatesAutoresizingMaskIntoConstraints = false
        scrollStack.axis = .vertical
        scrollStack.spacing = 8
        scrollStack.alignment = .fill

        for index in 0..<24 {
            let label = UILabel()
            label.text = "Row \(index)"
            label.accessibilityIdentifier = "fixture.scroll.item.\(index)"
            label.isAccessibilityElement = true
            scrollStack.addArrangedSubview(label)
        }

        let content = UIStackView(arrangedSubviews: [textField, submitButton, statusLabel, scrollView])
        content.translatesAutoresizingMaskIntoConstraints = false
        content.axis = .vertical
        content.spacing = 12
        content.alignment = .fill

        scrollView.addSubview(scrollStack)
        view.addSubview(content)

        NSLayoutConstraint.activate([
            content.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 16),
            content.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
            content.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
            content.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -16),

            scrollStack.topAnchor.constraint(equalTo: scrollView.contentLayoutGuide.topAnchor, constant: 8),
            scrollStack.leadingAnchor.constraint(equalTo: scrollView.contentLayoutGuide.leadingAnchor, constant: 8),
            scrollStack.trailingAnchor.constraint(equalTo: scrollView.contentLayoutGuide.trailingAnchor, constant: -8),
            scrollStack.bottomAnchor.constraint(equalTo: scrollView.contentLayoutGuide.bottomAnchor, constant: -8),
            scrollStack.widthAnchor.constraint(equalTo: scrollView.frameLayoutGuide.widthAnchor, constant: -16),
            scrollView.heightAnchor.constraint(greaterThanOrEqualToConstant: 200),
        ])
    }

    @objc private func submitTapped() {
        view.endEditing(true)
        let text = textField.text ?? ""
        let alert = UIAlertController(
            title: "Fixture Alert",
            message: "Submitted: \(text)",
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { [weak self] _ in
            self?.statusLabel.text = "cancelled"
        })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak self] _ in
            self?.statusLabel.text = "submitted: \(text)"
        })
        present(alert, animated: true)
    }
}
