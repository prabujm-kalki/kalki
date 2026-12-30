'use client';

import React, { useState, useEffect, use } from 'react';
import Link from 'next/link';
import { Save, X, Sparkles, Printer, Trash2, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useSessionView } from '@/components/AppShell';
import { apiDelete, apiGet, apiPost, apiPut } from '@/lib/api';
import { translateItemName } from '@/lib/itemTranslation';
import { BarcodeSvg, printBarcodeLabelsPdf } from '@/components/inventory/BarcodeSvg';
import { KalkiInput } from "@/components/ui/KalkiInput";
import { KalkiSelect } from "@/components/ui/KalkiSelect";
import { KalkiButton } from "@/components/ui/KalkiButton";
import { KalkiSection } from "@/components/ui/KalkiSection";
import { KalkiPageHeader } from "@/components/ui/KalkiPageHeader";
import { KalkiActionBar } from "@/components/ui/KalkiActionBar";

export default function EditItemPage({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const itemId = resolvedParams.id;
  const router = useRouter();
  const searchParams = useSearchParams();
  const { selected } = useSessionView();

  const orgId = searchParams.get('organizationId') || selected?.organizationId || '';
  const locId = searchParams.get('locationId') || selected?.locationId || '';
  const returnUrl = searchParams.get('returnUrl') || '';

  const [formData, setFormData] = useState({
    nameEn: '',
    nameTa: '',
    nameHi: '',
    imageUrl: '',
    itemType: 'PRODUCT' as 'RAW_MATERIAL' | 'CONSUMABLE' | 'EXPENSE' | 'MENU_ITEM' | 'PRODUCT',
    categoryId: '',
    subcategoryId: '',
    isActive: true,
    isTrackable: true,
    currentPrice: '',
    maxPrice: '',
    unit: 'Kg',
    baseMinStock: '',
    targetStock: '',
    replenishmentStrategy: 'top_up',
    reorderQuantity: '',
    purchaseUnit: '',
    purchaseUnitConversion: '',
    prepUnit: '',
    prepUnitConversion: '',
    roundToWhole: false,
    // Hidden fields with defaults for API requirements
    orderFrequency: { daily: true, mon: false, tue: false, wed: false, thu: false, fri: false, sat: false, sun: false },
    customIntervalDays: '',
    fridaySurge: 25,
    saturdaySurge: 30,
    linkedVendors: [] as string[],
  });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [translating, setTranslating] = useState(false);

  const handleAutoTranslate = async () => {
    if (!formData.nameEn) return;
    setTranslating(true);
    try {
      const { nameTa, nameHi } = await translateItemName(formData.nameEn);
      setFormData(prev => ({
        ...prev,
        nameTa: nameTa || prev.nameTa,
        nameHi: nameHi || prev.nameHi,
      }));
    } catch (err) {
      console.error("Translation failed", err);
      alert("Failed to auto-translate. Please try manually.");
    } finally {
      setTranslating(false);
    }
  };
  const [loading, setLoading] = useState(true);
  
  const [vendorList, setVendorList] = useState<{ id: string; name: string }[]>([]);
  const [categories, setCategories] = useState<{ id: string; name: string }[]>([]);
  const [subcategories, setSubcategories] = useState<{ id: string; name: string }[]>([]);
  const [barcodes, setBarcodes] = useState<Array<{ id: string; barcode: string; label?: string | null; createdAt?: string }>>([]);
  const [newBarcodeCode, setNewBarcodeCode] = useState('');
  const [newBarcodeLabel, setNewBarcodeLabel] = useState('');
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const [barcodeMsg, setBarcodeMsg] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!orgId || !locId) return;
    const query = new URLSearchParams({
      organizationId: orgId,
      locationId: locId,
    });
    
    // Fetch Vendors
    apiGet<{ items: { id: string; name: string }[] }>(`/api/vendors?${query.toString()}`)
      .then(payload => setVendorList(payload.items || []))
      .catch(console.error);
      
    // Fetch Item Data
    apiGet<{ item: any; vendorIds: string[]; barcodes?: Array<{ id: string; barcode: string; label?: string | null; createdAt?: string }> }>(`/api/items/${itemId}?${query.toString()}`)
      .then(payload => {
        setBarcodes(payload.barcodes || []);
        setFormData({
          nameEn: payload.item.nameEn || '',
          nameTa: payload.item.nameTa || '',
          nameHi: payload.item.nameHi || '',
          imageUrl: payload.item.imageUrl || '',
          itemType: payload.item.itemType || 'RAW_MATERIAL',
          categoryId: payload.item.categoryId || '',
          subcategoryId: payload.item.subcategoryId || '',
          isActive: payload.item.isActive,
          isTrackable: payload.item.isTrackable,
          currentPrice: payload.item.currentPrice || '',
          maxPrice: payload.item.maxPrice || '',
          unit: payload.item.unit || 'Kg',
          baseMinStock: payload.item.baseMinStock || '',
          targetStock: payload.item.targetStock || '',
          replenishmentStrategy: payload.item.replenishmentStrategy || 'top_up',
          reorderQuantity: payload.item.reorderQuantity || '',
          purchaseUnit: payload.item.purchaseUnit || '',
          purchaseUnitConversion: payload.item.purchaseUnitConversion?.toString() || '',
          prepUnit: payload.item.prepUnit || '',
          prepUnitConversion: payload.item.prepUnitConversion?.toString() || '',
          roundToWhole: Boolean(payload.item.roundToWhole),
          orderFrequency: payload.item.orderFrequency || { daily: true, mon: false, tue: false, wed: false, thu: false, fri: false, sat: false, sun: false },
          customIntervalDays: payload.item.orderFrequency?.customIntervalDays?.toString() || '',
          fridaySurge: payload.item.fridaySurge !== null && payload.item.fridaySurge !== undefined ? Number(payload.item.fridaySurge) : 25,
          saturdaySurge: payload.item.saturdaySurge !== null && payload.item.saturdaySurge !== undefined ? Number(payload.item.saturdaySurge) : 30,
          linkedVendors: payload.vendorIds || [],
        });
        setLoading(false);
      })
      .catch(err => {
        setError(err.message || "Failed to load item data.");
        setLoading(false);
      });
  }, [orgId, locId, itemId]);

  const [itemTypesList, setItemTypesList] = useState<{ code: string; name: string; categoryType: string }[]>([]);

  useEffect(() => {
    if (!orgId) return;
    fetch(`/api/item-types?organizationId=${orgId}&activeOnly=true`)
      .then(res => res.json())
      .then(data => setItemTypesList(Array.isArray(data) ? data : []))
      .catch(console.error);
  }, [orgId]);

  useEffect(() => {
    if (!orgId) return;
    const matchedType = itemTypesList.find(t => t.code === formData.itemType);
    const catType = matchedType
      ? matchedType.categoryType
      : (formData.itemType === 'PRODUCT' || formData.itemType === 'MENU_ITEM') ? 'MENU' : 'PROCUREMENT';
    fetch(`/api/item-categories?organizationId=${orgId}&categoryType=${catType}`)
      .then(res => res.json())
      .then(data => setCategories(Array.isArray(data) ? data : []))
      .catch(console.error);
  }, [orgId, formData.itemType, itemTypesList]);

  useEffect(() => {
    if (formData.categoryId) {
      fetch(`/api/item-subcategories?categoryId=${formData.categoryId}`)
        .then(res => res.json())
        .then(data => setSubcategories(Array.isArray(data) ? data : []))
        .catch(console.error);
    } else {
      setSubcategories([]);
      setFormData(prev => ({ ...prev, subcategoryId: '' }));
    }
  }, [formData.categoryId]);

  const handleSave = async () => {
    setError(null);
    const activeOrgId = orgId || selected?.organizationId;
    const activeLocId = locId || selected?.locationId;
    if (!activeOrgId || !activeLocId) {
      setError("Please select an organization and location from the top navigation before saving.");
      return;
    }
    
    setSaving(true);
    try {
      const res = await fetch(`/api/items/${itemId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          organizationId: activeOrgId,
          locationId: activeLocId,
          currentPrice: Number(formData.currentPrice),
          maxPrice: Number(formData.maxPrice),
          baseMinStock: Number(formData.baseMinStock),
          targetStock: formData.replenishmentStrategy === 'top_up' ? Number(formData.targetStock) : undefined,
          replenishmentStrategy: formData.replenishmentStrategy,
          reorderQuantity: formData.replenishmentStrategy === 'fixed' ? Number(formData.reorderQuantity) : undefined,
          purchaseUnit: formData.purchaseUnit || undefined,
          purchaseUnitConversion: formData.purchaseUnitConversion ? Number(formData.purchaseUnitConversion) : undefined,
          prepUnit: formData.prepUnit || undefined,
          prepUnitConversion: formData.prepUnitConversion ? Number(formData.prepUnitConversion) : undefined,
          orderFrequency: {
            ...formData.orderFrequency,
            customIntervalDays: formData.customIntervalDays ? Number(formData.customIntervalDays) : undefined
          },
          fridaySurge: Number(formData.fridaySurge),
          saturdaySurge: Number(formData.saturdaySurge),
          categoryId: formData.categoryId || undefined,
          subcategoryId: formData.subcategoryId || undefined,
          vendorIds: formData.linkedVendors.length > 0 ? formData.linkedVendors : ['00000000-0000-0000-0000-000000000000'],
        })
      });
      
      if (!res.ok) {
        const data = await res.json();
        if (Array.isArray(data.error)) {
          const messages = data.error.map((e: any) => {
            const field = e.path && e.path.length > 0 ? e.path[e.path.length - 1] : '';
            return field ? `${field}: ${e.message}` : e.message;
          });
          throw new Error(messages.join(' | '));
        }
        throw new Error(data.error || 'Failed to save');
      }
      const nextQuery = new URLSearchParams({
        organizationId: activeOrgId,
        locationId: activeLocId,
      });
      if (returnUrl) {
        router.push(returnUrl);
      } else {
        router.push(`/purchasing/items?${nextQuery.toString()}`);
      }
    } catch (err: any) {
      setError(err.message);
      setSaving(false);
    }
  };

  const StatusActions = (
    <div className="row" style={{ gap: '1rem', alignItems: 'center' }}>
      <label className="row" style={{ cursor: 'pointer', gap: '0.25rem' }}>
        <input 
          type="radio" 
          checked={formData.isActive} 
          onChange={() => setFormData(p => ({ ...p, isActive: true }))} 
        /> Active
      </label>
      <label className="row" style={{ cursor: 'pointer', gap: '0.25rem' }}>
        <input 
          type="radio" 
          checked={!formData.isActive} 
          onChange={() => setFormData(p => ({ ...p, isActive: false }))} 
        /> Inactive
      </label>
    </div>
  );

  if (loading) {
    return <div className="app-main"><div className="status-message">Loading...</div></div>;
  }

  const backUrl = returnUrl || `/purchasing/items${selected ? `?organizationId=${selected.organizationId}&locationId=${selected.locationId}` : ''}`;
  const backLabel = returnUrl.includes('/vendors/') ? '← Back to Vendor' : '← Back to Items';

  return (
    <div className="app-main">
      <KalkiPageHeader 
        title="EDIT ITEM"
        breadcrumbs={<Link href={backUrl} className="nav-link">{backLabel}</Link>}
        actions={StatusActions}
      />
      
      {error && <div className="status-message error" style={{ color: 'red', marginBottom: '1rem', padding: '1rem', background: '#fee2e2', borderRadius: '4px' }}>{error}</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', paddingBottom: '6rem' }}>
        <KalkiSection title="1. ITEM DETAILS & TRANSLATION" icon="📌">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.5rem' }}>
              <div style={{ flex: 1 }}>
                <KalkiInput 
                  label="Item Name (English)" 
                  required
                  value={formData.nameEn} 
                  onChange={e => setFormData(p => ({ ...p, nameEn: e.target.value }))}
                  placeholder="Enter item name..."
                />
              </div>
              <button 
                type="button" 
                className="secondary-button"
                style={{ padding: '0 1rem', height: '42px', display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: translating ? 'wait' : 'pointer' }}
                onClick={handleAutoTranslate}
                disabled={translating || !formData.nameEn}
                title="Auto-Translate to Tamil & Hindi"
              >
                {translating ? '⏳...' : '🌐 Translate'}
              </button>
            </div>
            <KalkiInput 
              label="Item Name (Tamil)" 
              required
              value={formData.nameTa} 
              onChange={e => setFormData(p => ({ ...p, nameTa: e.target.value }))}
            />
            <KalkiInput 
              label="Item Name (Hindi)" 
              required
              value={formData.nameHi} 
              onChange={e => setFormData(p => ({ ...p, nameHi: e.target.value }))}
            />
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.75rem' }}>
              {formData.imageUrl && (
                <img
                  src={formData.imageUrl}
                  alt={formData.nameEn || 'Item preview'}
                  style={{ width: '42px', height: '42px', borderRadius: '8px', objectFit: 'cover', border: '1px solid #e2e8f0', flexShrink: 0 }}
                />
              )}
              <div style={{ flex: 1 }}>
                <KalkiInput
                  label="Item Image URL (Optional)"
                  placeholder="/images/items/tomato.jpg"
                  value={formData.imageUrl}
                  onChange={e => setFormData(p => ({ ...p, imageUrl: e.target.value }))}
                />
              </div>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '1rem' }}>
            <KalkiSelect
              label="Item Type"
              value={formData.itemType}
              onChange={e => {
                const nextType = e.target.value as any;
                const getCatType = (code: string) => {
                  const matched = itemTypesList.find(t => t.code === code);
                  if (matched) return matched.categoryType;
                  return (code === 'PRODUCT' || code === 'MENU_ITEM') ? 'MENU' : 'PROCUREMENT';
                };
                const categoryTypeChanged = getCatType(formData.itemType) !== getCatType(nextType);
                setFormData(p => ({
                  ...p,
                  itemType: nextType,
                  categoryId: categoryTypeChanged ? '' : p.categoryId,
                  subcategoryId: categoryTypeChanged ? '' : p.subcategoryId,
                  isTrackable: nextType === 'EXPENSE' || nextType === 'CONSUMABLE' ? false : p.isTrackable,
                }));
              }}
            >
              {itemTypesList.length > 0 ? (
                itemTypesList.map(t => (
                  <option key={t.code} value={t.code}>{t.name}</option>
                ))
              ) : (
                <>
                  <option value="PRODUCT">Product / Finished Good (Sales &amp; Billing)</option>
                  <option value="MENU_ITEM">Menu Item (POS / Kitchen)</option>
                  <option value="RAW_MATERIAL">Raw Material / Ingredient</option>
                  <option value="CONSUMABLE">Consumable (Non-Recipe Physical Goods)</option>
                  <option value="EXPENSE">Operating Expense / Service (Non-Stock)</option>
                </>
              )}
            </KalkiSelect>
            <div />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginTop: '1rem' }}>
            <KalkiSelect
              label="Category"
              value={formData.categoryId}
              onChange={e => setFormData(p => ({ ...p, categoryId: e.target.value }))}
            >
              <option value="">-- No Category --</option>
              {categories.map(cat => (
                <option key={cat.id} value={cat.id}>{cat.name}</option>
              ))}
            </KalkiSelect>
            
            <KalkiSelect
              label="Subcategory"
              value={formData.subcategoryId}
              onChange={e => setFormData(p => ({ ...p, subcategoryId: e.target.value }))}
              disabled={!formData.categoryId}
            >
              <option value="">-- No Subcategory --</option>
              {subcategories.map(sub => (
                <option key={sub.id} value={sub.id}>{sub.name}</option>
              ))}
            </KalkiSelect>
          </div>
          {formData.itemType !== 'EXPENSE' && formData.itemType !== 'CONSUMABLE' && (
          <div className="kalki-field" style={{ marginTop: '1rem' }}>
            <label className="row" style={{ cursor: 'pointer', gap: '0.5rem', fontWeight: 600 }}>
              <input 
                type="checkbox" 
                checked={formData.isTrackable} 
                onChange={(e) => setFormData(p => ({ ...p, isTrackable: e.target.checked }))} 
                style={{ width: '1.2rem', height: '1.2rem' }}
              />
              Trackable Inventory Item
            </label>
            <p className="kalki-error-text" style={{ color: 'var(--kalki-foreground-muted)', fontSize: '0.85rem', marginTop: '0.25rem' }}>
              Uncheck for items (like Salt, Tamarind) that are ordered and received, but their daily POS consumption is NOT strictly tracked.
            </p>
          </div>
          )}
        </KalkiSection>

        <KalkiSection title="2. PRICING & MEASUREMENT" icon="💰">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem' }}>
            <KalkiInput 
              label="Current Price" 
              required
              type="number"
              placeholder="₹"
              value={formData.currentPrice} 
              onChange={e => setFormData(p => ({ ...p, currentPrice: e.target.value }))} 
            />
            <KalkiInput 
              label="Max Price" 
              required
              type="number"
              placeholder="₹"
              value={formData.maxPrice} 
              onChange={e => setFormData(p => ({ ...p, maxPrice: e.target.value }))} 
            />
            <KalkiSelect
              label="Unit of Measure"
              required
              value={formData.unit} 
              onChange={e => setFormData(p => ({ ...p, unit: e.target.value }))}
            >
              {formData.unit && !['Kg', 'Liter', 'Gram', 'ml', 'Piece', 'NOS', 'Dozen', 'Bottle', 'Box', 'Packet', 'Tray', 'Can', 'Bag', 'Cup'].includes(formData.unit) && (
                <option value={formData.unit}>{formData.unit}</option>
              )}
              <option value="Kg">Kg</option>
              <option value="Gram">Gram</option>
              <option value="Liter">Liter</option>
              <option value="ml">ml</option>
              <option value="Piece">Piece</option>
              <option value="NOS">NOS</option>
              <option value="Dozen">Dozen</option>
              <option value="Bottle">Bottle</option>
              <option value="Box">Box</option>
              <option value="Packet">Packet</option>
              <option value="Tray">Tray</option>
              <option value="Can">Can</option>
              <option value="Bag">Bag</option>
              <option value="Cup">Cup</option>
            </KalkiSelect>
          </div>
        </KalkiSection>

        <KalkiSection title="3. VENDOR MAPPING" icon="🤝">
          <KalkiSelect 
            label="Linked Vendors"
            required
            onChange={e => {
              const val = e.target.value;
              if (val && !formData.linkedVendors.includes(val as never)) {
                setFormData(p => ({ ...p, linkedVendors: [...p.linkedVendors, val] as never[] }));
              }
              e.target.value = "";
            }}
          >
            <option value="">Search and select vendors...</option>
            {vendorList.map(v => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </KalkiSelect>
          
          <div className="row" style={{ marginTop: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            {formData.linkedVendors.map(vendorId => {
              const vendorName = vendorList.find(v => v.id === vendorId)?.name || 'Unknown Vendor';
              return (
                <span key={vendorId} className="pill" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--kalki-primary-light)', color: 'var(--kalki-primary)', padding: '0.25rem 0.75rem', borderRadius: '999px', fontSize: '0.85rem', fontWeight: 500 }}>
                  {vendorName} 
                  <X size={14} style={{cursor:'pointer'}} onClick={() => setFormData(p => ({ ...p, linkedVendors: p.linkedVendors.filter(id => id !== vendorId) }))} />
                </span>
              );
            })}
          </div>
        </KalkiSection>

        <KalkiSection title="4. INVENTORY RULES & RECURRENCE" icon="📅">
          
          <div style={{ marginBottom: '1.5rem' }}>
            <label style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: 'var(--kalki-foreground)', marginBottom: '0.5rem' }}>
              Replenishment Strategy
            </label>
            <div style={{ display: 'flex', gap: '1.5rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                <input 
                  type="radio" 
                  name="replenishmentStrategy"
                  checked={formData.replenishmentStrategy === 'top_up'}
                  onChange={() => setFormData(p => ({ ...p, replenishmentStrategy: 'top_up', reorderQuantity: '' }))}
                />
                <div>
                  <div style={{ fontWeight: 500 }}>Maintainable Value (Top-Up)</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--kalki-foreground-muted)' }}>Dynamically orders exact amount needed to reach target stock.</div>
                </div>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer' }}>
                <input 
                  type="radio" 
                  name="replenishmentStrategy"
                  checked={formData.replenishmentStrategy === 'fixed'}
                  onChange={() => setFormData(p => ({ ...p, replenishmentStrategy: 'fixed', targetStock: '' }))}
                />
                <div>
                  <div style={{ fontWeight: 500 }}>Fixed Bulk (Standardized)</div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--kalki-foreground-muted)' }}>Orders a strict fixed amount (e.g. 1 Bag) when stock is low.</div>
                </div>
              </label>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: '1rem' }}>
            <KalkiInput 
              label={`Base Minimum Stock (${formData.unit})`}
              required
              type="number" 
              value={formData.baseMinStock} 
              onChange={e => setFormData(p => ({ ...p, baseMinStock: e.target.value }))} 
            />
            
            {formData.replenishmentStrategy === 'top_up' ? (
              <KalkiInput 
                label={`Maintainable Target (${formData.unit})`}
                type="number" 
                value={formData.targetStock} 
                required
                onChange={e => setFormData(p => ({ ...p, targetStock: e.target.value }))} 
              />
            ) : (
              <KalkiInput 
                label={`Fixed Reorder Qty (in ${formData.purchaseUnit || formData.unit})`}
                type="number" 
                value={formData.reorderQuantity} 
                required
                onChange={e => setFormData(p => ({ ...p, reorderQuantity: e.target.value }))} 
              />
            )}

            <KalkiSelect
              label="Purchase Unit (Optional)"
              value={formData.purchaseUnit}
              onChange={e => setFormData(p => ({ ...p, purchaseUnit: e.target.value }))}
            >
              <option value="">Same as Base Unit</option>
              <option value="Bag">Bag</option>
              <option value="Box">Box</option>
              <option value="Carton">Carton</option>
              <option value="Sack">Sack</option>
              <option value="Kg">Kg</option>
              <option value="Liter">Liter</option>
              <option value="Piece">Piece</option>
            </KalkiSelect>
            <KalkiInput 
              label={`Qty per ${formData.purchaseUnit || 'Unit'} (in ${formData.unit})`}
              type="number" 
              placeholder={`e.g. 50`}
              value={formData.purchaseUnitConversion} 
              onChange={e => setFormData(p => ({ ...p, purchaseUnitConversion: e.target.value }))} 
            />
          </div>
        </KalkiSection>

        <KalkiSection title="4.5 PREP / SECONDARY UNIT (OPTIONAL FOR MEATS & PRE-PREPPED ITEMS)" icon="🍗">
          <p style={{ color: 'var(--kalki-text-secondary)', fontSize: '0.85rem', marginBottom: '1rem', marginTop: '-0.25rem' }}>
            Configure only if kitchen pre-preps this item into standard portions (e.g., half-boiled chicken/mutton in Cups or Portions). 
            Leave blank for grocery and vegetables.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <KalkiSelect
              label="Kitchen Prep Unit (Optional)"
              value={formData.prepUnit}
              onChange={e => setFormData(p => ({ ...p, prepUnit: e.target.value }))}
            >
              <option value="">No Prep Unit (Base Unit only)</option>
              <option value="Cup">Cup</option>
              <option value="Portion">Portion</option>
              <option value="Bowl">Bowl</option>
              <option value="Plate">Plate</option>
              <option value="Tub">Tub</option>
              <option value="Piece">Piece</option>
            </KalkiSelect>
            <KalkiInput 
              label={`Base ${formData.unit} per 1 ${formData.prepUnit || 'Prep Unit'}`}
              type="number" 
              step="any"
              placeholder="e.g. 0.200 (for 200g per cup)"
              value={formData.prepUnitConversion} 
              onChange={e => setFormData(p => ({ ...p, prepUnitConversion: e.target.value }))} 
            />
          </div>

          <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px dashed var(--kalki-border)' }}>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer' }}>
              <input 
                type="checkbox" 
                checked={formData.roundToWhole} 
                onChange={e => setFormData(p => ({ ...p, roundToWhole: e.target.checked }))}
                style={{ width: '18px', height: '18px', marginTop: '2px', cursor: 'pointer' }}
              />
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--kalki-foreground)' }}>
                  Round order quantity up to next full {formData.unit || 'unit'} (No fractions in PO)
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--kalki-foreground-muted)', marginTop: '2px' }}>
                  When calculated shortfall is fractional (e.g. 0.600 {formData.unit || 'Kg'}), round up to the next full number (1 {formData.unit || 'Kg'}) when generating Purchase Orders.
                </div>
              </div>
            </label>
          </div>
        </KalkiSection>

        <KalkiSection title="5. DEMAND SURGE MULTIPLIERS (Overrides)" icon="📈">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
            <div className="kalki-field">
              <label className="row" style={{ gap: '0.5rem', marginBottom: '0.5rem', cursor: 'pointer' }}>
                <input 
                  type="checkbox" 
                  checked={Number(formData.fridaySurge) > 0} 
                  onChange={e => setFormData(p => ({ ...p, fridaySurge: e.target.checked ? 25 : 0 }))} 
                />
                Friday Night Order Surge (%)
              </label>
              <input 
                className="kalki-input" 
                type="number" 
                min="0"
                step="1"
                disabled={Number(formData.fridaySurge) <= 0}
                style={{ opacity: Number(formData.fridaySurge) <= 0 ? 0.6 : 1 }}
                value={formData.fridaySurge} 
                onChange={e => setFormData(p => ({ ...p, fridaySurge: Number(e.target.value) }))} 
              />
            </div>
            <div className="kalki-field">
              <label className="row" style={{ gap: '0.5rem', marginBottom: '0.5rem', cursor: 'pointer' }}>
                <input 
                  type="checkbox" 
                  checked={Number(formData.saturdaySurge) > 0} 
                  onChange={e => setFormData(p => ({ ...p, saturdaySurge: e.target.checked ? 30 : 0 }))} 
                />
                Saturday Night Order Surge (%)
              </label>
              <input 
                className="kalki-input" 
                type="number" 
                min="0"
                step="1"
                disabled={Number(formData.saturdaySurge) <= 0}
                style={{ opacity: Number(formData.saturdaySurge) <= 0 ? 0.6 : 1 }}
                value={formData.saturdaySurge} 
                onChange={e => setFormData(p => ({ ...p, saturdaySurge: Number(e.target.value) }))} 
              />
            </div>
          </div>
        </KalkiSection>

        <KalkiSection title="6. BARCODES & LABELS" icon="🏷️">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            {barcodeMsg && (
              <div
                style={{
                  padding: '0.55rem 0.75rem',
                  borderRadius: '6px',
                  fontSize: '0.83rem',
                  fontWeight: 500,
                  backgroundColor: barcodeMsg.tone === 'error' ? '#fef2f2' : '#ecfdf5',
                  border: `1px solid ${barcodeMsg.tone === 'error' ? '#fecaca' : '#a7f3d0'}`,
                  color: barcodeMsg.tone === 'error' ? '#b91c1c' : '#047857',
                }}
              >
                {barcodeMsg.text}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <span style={{ fontSize: '0.82rem', color: '#64748b' }}>
                Assign internal Code-128 barcodes or scan manufacturer EAN/UPC codes for quick stock lookup &amp; label printing.
              </span>
              {barcodes.length > 0 && (
                <KalkiButton
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    printBarcodeLabelsPdf(
                      barcodes.map((b) => ({
                        barcode: b.barcode,
                        itemName: formData.nameEn || 'Item',
                        unit: formData.unit,
                      })),
                      `barcode-${(formData.nameEn || 'item').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`,
                    )
                  }
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem' }}
                >
                  <Printer size={14} /> Print Label PDF
                </KalkiButton>
              )}
            </div>

            {barcodes.length === 0 ? (
              <div style={{ padding: '0.75rem 0.9rem', borderRadius: '8px', border: '1px dashed #cbd5e1', backgroundColor: '#f8fafc', fontSize: '0.83rem', color: '#64748b' }}>
                No barcode assigned to this item yet. Click <strong>Auto-Generate</strong> or enter a code below.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {barcodes.map((b) => (
                  <div
                    key={b.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                      padding: '0.6rem 0.8rem',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0',
                      backgroundColor: '#ffffff',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                      <code style={{ fontSize: '0.9rem', fontWeight: 700, color: '#0f172a', backgroundColor: '#f1f5f9', padding: '0.2rem 0.5rem', borderRadius: '4px' }}>
                        {b.barcode}
                      </code>
                      {b.label && (
                        <span style={{ fontSize: '0.78rem', color: '#475569', backgroundColor: '#e2e8f0', padding: '0.15rem 0.45rem', borderRadius: '999px' }}>
                          {b.label}
                        </span>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <BarcodeSvg value={b.barcode} height={26} />
                      <button
                        type="button"
                        disabled={barcodeBusy}
                        onClick={async () => {
                          if (!orgId || !locId) return;
                          setBarcodeBusy(true);
                          setBarcodeMsg(null);
                          try {
                            await apiDelete(`/api/inventory/barcodes?organizationId=${orgId}&locationId=${locId}&id=${b.id}`);
                            setBarcodes((prev) => prev.filter((x) => x.id !== b.id));
                            setBarcodeMsg({ tone: 'success', text: `Removed barcode ${b.barcode}.` });
                          } catch (err) {
                            setBarcodeMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to remove barcode' });
                          } finally {
                            setBarcodeBusy(false);
                          }
                        }}
                        title="Remove barcode"
                        style={{
                          padding: '0.35rem 0.5rem',
                          borderRadius: '6px',
                          border: '1px solid #fecaca',
                          backgroundColor: '#fef2f2',
                          color: '#b91c1c',
                          cursor: barcodeBusy ? 'not-allowed' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', paddingTop: '0.35rem' }}>
              <input
                className="kalki-input"
                type="text"
                value={newBarcodeCode}
                onChange={(e) => setNewBarcodeCode(e.target.value)}
                placeholder="Scan manufacturer EAN or enter code..."
                style={{ flex: 2, minWidth: '200px' }}
              />
              <input
                className="kalki-input"
                type="text"
                value={newBarcodeLabel}
                onChange={(e) => setNewBarcodeLabel(e.target.value)}
                placeholder="Label (optional, e.g. Case)"
                style={{ flex: 1, minWidth: '140px' }}
              />
              <KalkiButton
                type="button"
                variant="secondary"
                disabled={barcodeBusy || !newBarcodeCode.trim()}
                onClick={async () => {
                  if (!orgId || !locId || !newBarcodeCode.trim()) return;
                  setBarcodeBusy(true);
                  setBarcodeMsg(null);
                  try {
                    const res = await apiPost<{ barcode: { id: string; barcode: string; label?: string | null } }>('/api/inventory/barcodes', {
                      organizationId: orgId,
                      locationId: locId,
                      itemId,
                      barcode: newBarcodeCode.trim(),
                      label: newBarcodeLabel.trim() || undefined,
                    });
                    setBarcodes((prev) => [...prev, res.barcode]);
                    setNewBarcodeCode('');
                    setNewBarcodeLabel('');
                    setBarcodeMsg({ tone: 'success', text: `Assigned barcode ${res.barcode.barcode}.` });
                  } catch (err) {
                    setBarcodeMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to assign barcode' });
                  } finally {
                    setBarcodeBusy(false);
                  }
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
              >
                <Plus size={14} /> Assign Code
              </KalkiButton>
              <KalkiButton
                type="button"
                variant="primary"
                disabled={barcodeBusy}
                onClick={async () => {
                  if (!orgId || !locId) return;
                  setBarcodeBusy(true);
                  setBarcodeMsg(null);
                  try {
                    const res = await apiPost<{ barcode: { id: string; barcode: string; label?: string | null } }>('/api/inventory/barcodes', {
                      action: 'AUTO_GENERATE',
                      organizationId: orgId,
                      locationId: locId,
                      itemId,
                      label: newBarcodeLabel.trim() || undefined,
                    });
                    setBarcodes((prev) => [...prev, res.barcode]);
                    setNewBarcodeLabel('');
                    setBarcodeMsg({ tone: 'success', text: `Generated barcode ${res.barcode.barcode}.` });
                  } catch (err) {
                    setBarcodeMsg({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to generate barcode' });
                  } finally {
                    setBarcodeBusy(false);
                  }
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', backgroundColor: '#0f766e', borderColor: '#0f766e' }}
              >
                <Sparkles size={14} /> Auto-Generate
              </KalkiButton>
            </div>
          </div>
        </KalkiSection>
      </div>
      
      <KalkiActionBar>
        <KalkiButton 
          variant="secondary" 
          onClick={() => router.push(backUrl)}
        >
          Cancel
        </KalkiButton>
        <KalkiButton 
          variant="primary" 
          onClick={handleSave}
          isLoading={saving}
          style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}
        >
          <Save size={18} /> Update Item
        </KalkiButton>
      </KalkiActionBar>
    </div>
  );
}
