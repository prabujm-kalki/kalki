import { InventorySettingsClient } from "@/components/inventory/InventorySettingsClient";
import { BarcodeAndReorderPanel } from "@/components/inventory/BarcodeAndReorderPanel";

export default function InventorySettingsPage() {
  return (
    <>
      <InventorySettingsClient />
      <BarcodeAndReorderPanel />
    </>
  );
}
