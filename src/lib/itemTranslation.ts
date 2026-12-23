import { apiPost } from "@/lib/api";

export async function translateItemName(nameEn: string): Promise<{ nameTa: string; nameHi: string }> {
  return apiPost<{ nameTa: string; nameHi: string }>("/api/items/translate", { nameEn });
}
