import AppKit

func fail(_ code: Int32, _ message: String) -> Never {
    FileHandle.standardError.write(Data("\(message)\n".utf8))
    exit(code)
}

enum Operation {
    case get
    case imports
    case set(IconChoice, finder: Bool)
    case sync(IconChoice)

    init?(arguments: [String], store: IconStore) {
        switch arguments {
        case ["get"]: self = .get
        case ["imports"]: self = .imports
        default:
            guard arguments.count >= 2, let choice = store.choice(for: arguments[1])
            else { return nil }
            if arguments.count == 2, arguments[0] == "sync", !choice.isDefault {
                self = .sync(choice)
            } else if arguments.count == 3, arguments[0] == "set",
                      ["--dock-only", "--finder"].contains(arguments[2]) {
                self = .set(choice, finder: arguments[2] == "--finder")
            } else {
                return nil
            }
        }
    }
}

guard let executable = Bundle.main.executableURL?.resolvingSymlinksInPath() else {
    fail(65, "Cannot locate the installed helper.")
}
let helpers = executable.deletingLastPathComponent()
let contents = helpers.deletingLastPathComponent()
let appURL = contents.deletingLastPathComponent()
guard helpers.lastPathComponent == "Helpers", contents.lastPathComponent == "Contents",
      appURL.pathExtension == "app", let app = Bundle(url: appURL),
      let id = app.bundleIdentifier,
      app.object(forInfoDictionaryKey: "NSDockTilePlugIn") as? String == IconStore.pluginName,
      let plugin = Bundle(url: contents.appendingPathComponent("PlugIns/\(IconStore.pluginName)")),
      plugin.bundleIdentifier == id + IconStore.pluginIDSuffix,
      plugin.object(forInfoDictionaryKey: IconStore.applicationIDKey) as? String == id,
      let store = IconStore(applicationID: id, plugin: plugin) else {
    fail(65, "The helper and matching Dock plug-in must be installed inside the registered app.")
}

guard let operation = Operation(arguments: Array(CommandLine.arguments.dropFirst()), store: store) else {
    fail(64, "Expected get, imports, set <id> (--dock-only|--finder), or sync <custom-id>.")
}

func readChoice() -> IconChoice? {
    do { return try store.read() }
    catch { fail(74, "Cannot read the saved icon selection: \(error.localizedDescription)") }
}

func stamp(for choice: IconChoice) -> String? {
    guard let attrs = try? FileManager.default.attributesOfItem(atPath: appURL.path),
          let inode = attrs[.systemFileNumber] as? NSNumber,
          let volume = attrs[.systemNumber] as? NSNumber else { return nil }
    let version = app.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
    let release = app.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
    return "\(choice.rawValue)\n\(volume)\n\(inode)\n\(version)\n\(release)"
}

func validatedImage(for choice: IconChoice) -> NSImage {
    guard let image = choice.image(in: plugin) else {
        fail(66, "The requested PNG could not be decoded.")
    }
    return image
}

func applyFinder(_ image: NSImage?, stamp: String?) {
    store.invalidateFinderStamp()
    guard NSWorkspace.shared.setIcon(image, forFile: appURL.path, options: []) else {
        fail(2, "Selection is saved, but Finder's icon could not be changed.")
    }
    if let stamp { store.recordFinderStamp(stamp) }
}

switch operation {
case .imports:
    print(store.imports.path)
case .get:
    if let choice = readChoice() { print(choice.rawValue) }
case .set(let choice, let finder):
    let image = validatedImage(for: choice)
    do { try store.save(choice) }
    catch { fail(74, "Cannot save the icon selection: \(error.localizedDescription)") }
    store.notify()
    if finder {
        applyFinder(choice.isDefault ? nil : image,
                    stamp: choice.isDefault ? nil : stamp(for: choice))
    } else {
        store.invalidateFinderStamp()
    }
case .sync(let choice):
    guard readChoice() == choice else { exit(3) }
    let stamp = stamp(for: choice)
    if let stamp, store.hasFinderStamp(stamp) { exit(3) }
    applyFinder(validatedImage(for: choice), stamp: stamp)
}
