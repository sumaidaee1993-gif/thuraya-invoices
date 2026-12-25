
@objc(PrinterPlugin)
class PrinterPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PrinterPlugin"
    let jsName = "Printer"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise)]

    @objc func print(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let controller = UIPrintInteractionController.shared
            controller.printFormatter = self.bridge?.webView?.viewPrintFormatter()
            controller.present(animated: true, completionHandler: nil)
            call.resolve()
        }
    }
}

class MainViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PrinterPlugin())
    }
}
