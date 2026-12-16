import AppKit

let plugin = Bundle(url: URL(fileURLWithPath: CommandLine.arguments[1]))!
try plugin.loadAndReturnError()
let type = plugin.principalClass as! NSObject.Type
let instance = type.init() as! NSDockTilePlugIn
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let tile = app.dockTile

// Mirrors Electron's Dock-only path: atomic write plus systemPreferences.postNotification.
func write(_ choice: String) throws {
    try Data(choice.utf8).write(to: URL(fileURLWithPath: CommandLine.arguments[3]), options: .atomic)
    DistributedNotificationCenter.default().postNotificationName(
        Notification.Name(CommandLine.arguments[4]), object: nil, userInfo: [:], deliverImmediately: true)
}

func change(to choice: String) throws {
    let helper = Process()
    helper.executableURL = URL(fileURLWithPath: CommandLine.arguments[2])
    helper.arguments = ["set", choice, "--dock-only"]
    try helper.run()
    helper.waitUntilExit()
    precondition(helper.terminationStatus == 0)
}

func waitFor(_ condition: () -> Bool) {
    let deadline = Date().addingTimeInterval(5)
    while !condition() && Date() < deadline {
        RunLoop.main.run(until: Date().addingTimeInterval(0.025))
    }
    precondition(condition(), "Dock tile did not refresh")
}

instance.setDockTile(tile)
guard let originalImage = (tile.contentView as? NSImageView)?.image else {
    fatalError("Plug-in did not read and render the saved choice at load time")
}
precondition(originalImage.representations.first?.pixelsWide == 7, "Expected the imported copy")
try write("spring")
waitFor {
    guard let image = (tile.contentView as? NSImageView)?.image else { return false }
    return image !== originalImage
}
let spring = (tile.contentView as! NSImageView).image!
precondition(spring.representations.first?.pixelsWide == 1, "spring-macos overrode spring")
try change(to: "spring-macos")
waitFor { (tile.contentView as? NSImageView)?.image?.representations.first?.pixelsWide == 4 }
try write("default")
waitFor { tile.contentView == nil }
instance.setDockTile(nil)
try write("theme-42")
RunLoop.main.run(until: Date().addingTimeInterval(0.15))
precondition(tile.contentView == nil, "Detached Dock tile received a notification")
try change(to: "default")
print("plug-in rendered, observed changes, and reset")
