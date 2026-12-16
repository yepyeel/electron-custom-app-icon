import AppKit

@objc(ElectronCustomAppIconTile)
final class IconTilePlugin: NSObject, NSDockTilePlugIn {
    private var tile: NSDockTile?
    private let center = DistributedNotificationCenter.default()
    private let resources = Bundle(for: IconTilePlugin.self)
    private lazy var store: IconStore? = {
        guard let id = resources.object(forInfoDictionaryKey: IconStore.applicationIDKey) as? String,
              resources.bundleIdentifier == id + IconStore.pluginIDSuffix else { return nil }
        return IconStore(applicationID: id, plugin: resources)
    }()

    func setDockTile(_ dockTile: NSDockTile?) {
        if Thread.isMainThread {
            attach(dockTile)
        } else {
            DispatchQueue.main.async { [weak self] in self?.attach(dockTile) }
        }
    }

    private func attach(_ dockTile: NSDockTile?) {
        center.removeObserver(self)
        tile = dockTile
        guard dockTile != nil, let store else { return }
        center.addObserver(self, selector: #selector(changed(_:)), name: store.changed, object: nil,
                           suspensionBehavior: .deliverImmediately)
        render()
    }

    @objc private func changed(_ note: Notification) {
        DispatchQueue.main.async { [weak self] in self?.render() }
    }

    private func render() {
        guard let tile else { return }
        if let choice = try? store?.read(), !choice.isDefault,
           let image = choice.image(in: resources) {
            let view = NSImageView(frame: NSRect(origin: .zero, size: tile.size))
            view.imageScaling = .scaleProportionallyUpOrDown
            view.image = image
            tile.contentView = view
        } else {
            tile.contentView = nil
        }
        tile.display()
    }

    deinit { center.removeObserver(self) }
}
