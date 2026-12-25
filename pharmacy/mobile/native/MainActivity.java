package iq.saydaliyati.pos;

import android.content.Context;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PrinterPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @CapacitorPlugin(name = "Printer")
    public static class PrinterPlugin extends Plugin {
        @PluginMethod
        public void print(PluginCall call) {
            getActivity().runOnUiThread(() -> {
                PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                pm.print("receipt", getBridge().getWebView().createPrintDocumentAdapter("receipt"), new PrintAttributes.Builder().build());
                call.resolve();
            });
        }
    }
}
