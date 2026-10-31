import Capacitor

class ReadingBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(ReadingSecureCredentialsPlugin())
    }
}
