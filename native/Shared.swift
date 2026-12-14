import AppKit

enum IconChoice: String {
    case blue, purple, original = "default"

    func image(in bundle: Bundle) -> NSImage? {
        guard let url = bundle.url(forResource: rawValue, withExtension: "png"),
              let image = NSImage(contentsOf: url), image.isValid else { return nil }
        return image
    }
}

struct IconStore {
    static let pluginName = "ElectronCustomAppIcon.docktileplugin"
    static let applicationIDKey = "ElectronCustomAppIconApplicationIdentifier"
    static let pluginIDSuffix = ".ElectronCustomAppIcon"

    let directory: URL
    let changed: Notification.Name

    init?(applicationID: String) {
        guard applicationID.utf8.count <= 200,
              applicationID.range(of: #"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+\z"#,
                                  options: .regularExpression) != nil else { return nil }
        directory = FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support", isDirectory: true)
            .appendingPathComponent(applicationID, isDirectory: true)
            .appendingPathComponent("AppIcon", isDirectory: true)
        changed = Notification.Name("\(applicationID).electron-custom-app-icon.changed")
    }

    private var selectionFile: URL { directory.appendingPathComponent("selection.txt") }
    private var finderStamp: URL { directory.appendingPathComponent("finder-sync.txt") }

    func read() throws -> IconChoice? {
        let file: FileHandle
        do {
            file = try FileHandle(forReadingFrom: selectionFile)
        } catch let error as CocoaError
            where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            return nil
        }
        defer { try? file.close() }
        guard let bytes = try file.read(upToCount: 8),
              let id = String(data: bytes, encoding: .utf8) else { return nil }
        return IconChoice(rawValue: id)
    }

    func save(_ choice: IconChoice) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try Data(choice.rawValue.utf8).write(to: selectionFile, options: .atomic)
    }

    func notify() {
        DistributedNotificationCenter.default().postNotificationName(
            changed, object: nil, userInfo: nil, deliverImmediately: true)
    }

    func hasFinderStamp(_ stamp: String) -> Bool {
        (try? String(contentsOf: finderStamp, encoding: .utf8)) == stamp
    }

    func invalidateFinderStamp() {
        try? FileManager.default.removeItem(at: finderStamp)
    }

    func recordFinderStamp(_ stamp: String) {
        try? Data(stamp.utf8).write(to: finderStamp, options: .atomic)
    }
}
