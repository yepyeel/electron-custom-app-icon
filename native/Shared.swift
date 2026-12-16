import AppKit
import CryptoKit

struct IconChoice: Equatable {
    let rawValue: String
    var importedPNG: Data?
    var isDefault: Bool { rawValue == "default" }

    func image(in bundle: Bundle) -> NSImage? {
        if let importedPNG {
            guard let image = NSImage(data: importedPNG), image.isValid else { return nil }
            return image
        }
        // Bundle resource lookup can substitute a different ID like "spring-macos".
        guard let url = bundle.resourceURL?.appendingPathComponent(rawValue + ".png"),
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
    private let ids: Set<String>

    init?(applicationID: String, plugin: Bundle) {
        guard let url = plugin.url(forResource: "icons", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let names = try? JSONDecoder().decode([String].self, from: data),
              names.allSatisfy({ $0 == "default" || $0.lowercased() != "default" }),
              names.allSatisfy({ $0.range(of: #"^[A-Za-z0-9_-]{1,128}\z"#,
                                          options: .regularExpression) != nil }),
              Set(names.map { $0.lowercased() }).count == names.count else { return nil }
        ids = Set(names).union(["default"])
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

    var imports: URL { directory.appendingPathComponent("Imports", isDirectory: true) }

    func choice(for id: String) -> IconChoice? {
        if ids.contains(id) { return IconChoice(rawValue: id) }
        guard id.range(of: #"^import:[0-9a-f]{64}\z"#, options: .regularExpression) != nil else {
            return nil
        }
        let digest = String(id.dropFirst("import:".count))
        let folder = open(imports.path, O_RDONLY | O_DIRECTORY | O_NOFOLLOW)
        guard folder >= 0 else { return nil }
        defer { close(folder) }
        let fd = openat(folder, digest + ".png", O_RDONLY | O_NOFOLLOW | O_NONBLOCK)
        guard fd >= 0 else { return nil }
        let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
        var info = stat()
        let limit = 8 * 1024 * 1024
        guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG,
              info.st_size > 0, info.st_size <= limit,
              let data = try? file.read(upToCount: limit + 1), data.count == info.st_size,
              SHA256.hash(data: data).map({ String(format: "%02x", $0) }).joined() == digest,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              CGImageSourceGetType(source) as String? == "public.png",
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int, (1...4096).contains(width),
              let height = properties[kCGImagePropertyPixelHeight] as? Int, (1...4096).contains(height),
              CGImageSourceGetStatus(source) == .statusComplete else { return nil }
        return IconChoice(rawValue: id, importedPNG: data)
    }

    func read() throws -> IconChoice? {
        let file: FileHandle
        do {
            file = try FileHandle(forReadingFrom: selectionFile)
        } catch let error as CocoaError
            where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            return nil
        }
        defer { try? file.close() }
        guard let bytes = try file.read(upToCount: 129),
              let id = String(data: bytes, encoding: .ascii) else { return nil }
        return choice(for: id)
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
