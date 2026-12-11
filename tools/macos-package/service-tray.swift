import AppKit
import Dispatch

final class ServiceMenu: NSObject {
    private let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    private let serviceExit: DispatchSourceProcess

    init(pid: pid_t, port: String) {
        serviceExit = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit, queue: .main)
        super.init()

        item.button?.image = NSImage(systemSymbolName: "leaf", accessibilityDescription: "窗边番薯种植服务")
        item.button?.toolTip = "窗边番薯种植服务 (\(port))"

        let menu = NSMenu()
        for (title, action) in [("打开种植角", #selector(openTrial)), ("停止种植服务", #selector(stopService))] {
            let entry = menu.addItem(withTitle: title, action: action, keyEquivalent: "")
            entry.target = self
        }
        item.menu = menu

        serviceExit.setEventHandler { NSApplication.shared.terminate(nil) }
        serviceExit.resume()
    }

    @objc private func openTrial() { send("open\n") }
    @objc private func stopService() { send("stop\n") }

    private func send(_ line: String) {
        FileHandle.standardOutput.write(Data(line.utf8))
    }
}

let arguments = CommandLine.arguments
guard arguments.count == 3, let pid = pid_t(arguments[1]), pid == getppid() else { exit(1) }
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let menu = ServiceMenu(pid: pid, port: arguments[2])
withExtendedLifetime(menu) { app.run() }
