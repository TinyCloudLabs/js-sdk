import AppKit
import Foundation

final class TinyCloudMenuBarDelegate: NSObject, NSApplicationDelegate {
    private let cliPath: String
    private let statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
    private let menu = NSMenu()
    private let stateItem = NSMenuItem(title: "TinyCloud Node: Checking...", action: nil, keyEquivalent: "")
    private let storageItem = NSMenuItem(title: "Storage Used: --", action: nil, keyEquivalent: "")
    private let connectedItem = NSMenuItem(title: "Connected: --", action: nil, keyEquivalent: "")
    private let lanItem = NSMenuItem(title: "LAN HTTPS: Off", action: nil, keyEquivalent: "")
    private let remoteItem = NSMenuItem(title: "Remote: Off", action: nil, keyEquivalent: "")
    /// Upper bound for the OpenKey renewal wait started from the menu.
    private let renewLinkTimeoutSeconds: TimeInterval = 960
    private let renewLinkItem = NSMenuItem(title: "Link Approval Expires Soon — Renew...", action: #selector(renewLinkApproval), keyEquivalent: "")
    private let startItem = NSMenuItem(title: "Start Node", action: #selector(startNode), keyEquivalent: "")
    private let stopItem = NSMenuItem(title: "Stop Node", action: #selector(stopNode), keyEquivalent: "")
    private let restartItem = NSMenuItem(title: "Restart Node", action: #selector(restartNode), keyEquivalent: "")
    private var currentUrl = "http://127.0.0.1:8081"
    private var timer: Timer?

    init(cliPath: String) {
        self.cliPath = cliPath
        super.init()
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        menu.autoenablesItems = false
        if let button = statusItem.button {
            button.title = "TC ○"
            button.toolTip = "TinyCloud Local Node"
        }

        [stateItem, storageItem, connectedItem, lanItem, remoteItem].forEach {
            $0.isEnabled = false
            menu.addItem($0)
        }
        renewLinkItem.target = self
        renewLinkItem.isEnabled = true
        renewLinkItem.isHidden = true
        menu.addItem(renewLinkItem)
        menu.addItem(NSMenuItem.separator())

        startItem.target = self
        stopItem.target = self
        restartItem.target = self
        let copyItem = NSMenuItem(title: "Copy Node URL", action: #selector(copyUrl), keyEquivalent: "")
        copyItem.target = self
        let quitItem = NSMenuItem(title: "Quit Menu Bar", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self

        menu.addItem(startItem)
        menu.addItem(stopItem)
        menu.addItem(restartItem)
        menu.addItem(copyItem)
        menu.addItem(NSMenuItem.separator())
        menu.addItem(quitItem)

        statusItem.menu = menu
        refreshSnapshot()
        timer = Timer.scheduledTimer(withTimeInterval: 5.0, repeats: true) { [weak self] _ in
            self?.refreshSnapshot()
        }
    }

    /// Runs the CLI off the main thread. With `timeoutSeconds`, the process is terminated once the deadline passes.
    private func runCli(_ args: [String], timeoutSeconds: TimeInterval? = nil, completion: @escaping (Data?) -> Void) {
        DispatchQueue.global(qos: .utility).async { [cliPath] in
            let process = Process()
            process.executableURL = URL(fileURLWithPath: cliPath)
            process.arguments = args
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = FileHandle.nullDevice
            do {
                try process.run()
                var deadline: DispatchWorkItem?
                if let timeoutSeconds {
                    let item = DispatchWorkItem { [weak process] in
                        guard let process, process.isRunning else { return }
                        process.terminate()
                    }
                    deadline = item
                    DispatchQueue.global(qos: .utility).asyncAfter(deadline: .now() + timeoutSeconds, execute: item)
                }
                let data = pipe.fileHandleForReading.readDataToEndOfFile()
                process.waitUntilExit()
                deadline?.cancel()
                completion(process.terminationStatus == 0 ? data : nil)
            } catch {
                completion(nil)
            }
        }
    }

    private func refreshSnapshot() {
        runCli(["node", "tray", "--once", "--json"]) { [weak self] data in
            guard let self, let data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                return
            }
            DispatchQueue.main.async {
                let state = (json["state"] as? String) ?? "stopped"
                let url = (json["url"] as? String) ?? self.currentUrl
                self.currentUrl = url

                let running = state == "running"
                self.statusItem.button?.title = running ? "TC ●" : "TC ○"
                self.stateItem.title = running
                    ? "TinyCloud Node: Running (\(url))"
                    : "TinyCloud Node: \(state.capitalized)"
                self.startItem.isEnabled = !running
                self.stopItem.isEnabled = running || state == "degraded"

                if let storage = json["storage"] as? [String: Any],
                   let formatted = storage["formatted"] as? String {
                    self.storageItem.title = "Storage Used: \(formatted)"
                }

                if let connected = json["connected"] as? [String: Any] {
                    let spaces = (connected["spacesCount"] as? Int) ?? 0
                    let delegates = (connected["activeDelegatesCount"] as? Int) ?? 0
                    let profiles = (connected["localProfiles"] as? [Any])?.count ?? 0
                    let clients = max(delegates, profiles)
                    self.connectedItem.title = "Connected: \(spaces) space(s), \(clients) app/agent(s)"
                }

                let link = json["link"] as? [String: Any]
                let linkEnabled = (link?["enabled"] as? Bool) ?? false
                let lanUrl = (link?["localUrl"] as? String) ?? ((json["remote"] as? [String: Any])?["lanUrl"] as? String)
                if linkEnabled, let lanUrl {
                    self.lanItem.title = "LAN HTTPS: \(lanUrl)"
                } else if let lanUrl {
                    self.lanItem.title = "LAN HTTPS: \(lanUrl)"
                } else {
                    self.lanItem.title = "LAN HTTPS: Off"
                }

                if let remote = json["remote"] as? [String: Any],
                   let enabled = remote["enabled"] as? Bool, enabled,
                   let remoteUrl = remote["url"] as? String {
                    let active = (remote["active"] as? Bool) ?? true
                    self.remoteItem.title = active ? "Remote: \(remoteUrl)" : "Remote: \(remoteUrl) (connecting)"
                } else {
                    self.remoteItem.title = "Remote: Off (127.0.0.1 only)"
                }

                let needsRenewal = (link?["needsRenewal"] as? Bool) ?? false
                if needsRenewal {
                    let delegationStatus = link?["delegationStatus"] as? String
                    let daysRemaining = (link?["delegationDaysRemaining"] as? NSNumber)?.intValue
                    if delegationStatus == "expired" {
                        self.renewLinkItem.title = "Link Approval Expired — Renew..."
                    } else if let daysRemaining {
                        self.renewLinkItem.title = "Link Approval Expires Soon (\(daysRemaining)d) — Renew..."
                    } else {
                        self.renewLinkItem.title = "Link Approval Expires Soon — Renew..."
                    }
                    self.renewLinkItem.isEnabled = true
                    self.renewLinkItem.isHidden = false
                } else {
                    self.renewLinkItem.isHidden = true
                }
            }
        }
    }

    @objc private func renewLinkApproval() {
        renewLinkItem.isEnabled = false
        renewLinkItem.title = "Waiting for OpenKey approval..."
        runCli(["node", "link", "auth", "--renew", "--open", "--json"], timeoutSeconds: renewLinkTimeoutSeconds) { [weak self] _ in
            self?.refreshSnapshot()
        }
    }

    @objc private func startNode() {
        runCli(["node", "start", "--json"]) { [weak self] _ in self?.refreshSnapshot() }
    }

    @objc private func stopNode() {
        runCli(["node", "stop", "--json"]) { [weak self] _ in self?.refreshSnapshot() }
    }

    @objc private func restartNode() {
        runCli(["node", "restart", "--json"]) { [weak self] _ in self?.refreshSnapshot() }
    }

    @objc private func copyUrl() {
        let pasteboard = NSPasteboard.general
        pasteboard.clearContents()
        pasteboard.setString(currentUrl, forType: .string)
    }

    @objc private func quitApp() {
        timer?.invalidate()
        NSApplication.shared.terminate(nil)
    }
}

var cliPath = "/usr/local/bin/tinycloud"
let args = CommandLine.arguments
if let idx = args.firstIndex(of: "--cli"), idx + 1 < args.count {
    cliPath = args[idx + 1]
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = TinyCloudMenuBarDelegate(cliPath: cliPath)
app.delegate = delegate
app.run()
