"use client";

import React, { useState, useEffect, useMemo } from 'react';
import { Plus, Tag, ChevronRight, Edit2, CheckCircle2, Trash2, ArrowRightLeft, Check, X } from 'lucide-react';
import { useSessionView } from '@/components/AppShell';

type CategoryType = 'PROCUREMENT' | 'MENU';

interface ItemCategory {
  id: string;
  organizationId: string;
  name: string;
  code: string | null;
  categoryType: CategoryType;
  isActive: boolean;
  itemCount?: number;
  subcategoryCount?: number;
}

interface ItemSubcategory {
  id: string;
  categoryId: string;
  name: string;
  isActive: boolean;
}

export function ItemClassificationManager() {
  const { selected } = useSessionView();
  const [categories, setCategories] = useState<ItemCategory[]>([]);
  const [subcategories, setSubcategories] = useState<Record<string, ItemSubcategory[]>>({});
  const [activeTab, setActiveTab] = useState<CategoryType>('PROCUREMENT');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);

  const [newCatName, setNewCatName] = useState('');
  const [newSubcatName, setNewSubcatName] = useState('');
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editingCatName, setEditingCatName] = useState('');
  const [loading, setLoading] = useState(false);

  const filteredCategories = useMemo(
    () => categories.filter(c => (c.categoryType || 'PROCUREMENT') === activeTab),
    [categories, activeTab]
  );

  const procurementCount = useMemo(
    () => categories.filter(c => (c.categoryType || 'PROCUREMENT') === 'PROCUREMENT').length,
    [categories]
  );

  const menuCount = useMemo(
    () => categories.filter(c => c.categoryType === 'MENU').length,
    [categories]
  );

  useEffect(() => {
    if (selected) {
      loadCategories();
    }
  }, [selected]);

  useEffect(() => {
    if (filteredCategories.length === 0) {
      setSelectedCategoryId(null);
      return;
    }
    const stillVisible = filteredCategories.some(c => c.id === selectedCategoryId);
    if (!stillVisible) {
      setSelectedCategoryId(filteredCategories[0].id);
    }
  }, [activeTab, filteredCategories, selectedCategoryId]);

  const loadCategories = async () => {
    if (!selected) return;
    try {
      setLoading(true);
      const res = await fetch(`/api/item-categories?organizationId=${selected.organizationId}&includeCounts=true`);
      if (res.ok) {
        const data: ItemCategory[] = await res.json();
        setCategories(data);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedCategoryId) {
      loadSubcategories(selectedCategoryId);
    }
  }, [selectedCategoryId]);

  const loadSubcategories = async (categoryId: string) => {
    try {
      const res = await fetch(`/api/item-subcategories?categoryId=${categoryId}`);
      if (res.ok) {
        const data = await res.json();
        setSubcategories(prev => ({ ...prev, [categoryId]: data }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleCreateCategory = async () => {
    if (!newCatName.trim() || !selected) return;
    try {
      const res = await fetch('/api/item-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newCatName.trim(),
          organizationId: selected.organizationId,
          categoryType: activeTab,
        }),
      });
      if (res.ok) {
        const created: ItemCategory = await res.json();
        setNewCatName('');
        await loadCategories();
        setSelectedCategoryId(created.id);
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Failed to create category: ${errData.error || res.statusText}`);
      }
    } catch (e: any) {
      console.error(e);
      alert(`Error: ${e.message}`);
    }
  };

  const handleMoveCategory = async (e: React.MouseEvent, cat: ItemCategory) => {
    e.stopPropagation();
    if (!selected) return;
    const targetType: CategoryType = cat.categoryType === 'MENU' ? 'PROCUREMENT' : 'MENU';
    const targetLabel = targetType === 'MENU' ? 'Sales & POS Categories' : 'Purchasing Categories';
    if (!confirm(`Move "${cat.name}" to ${targetLabel}? Existing items and reports stay intact.`)) return;

    try {
      const res = await fetch('/api/item-categories', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: cat.id,
          organizationId: selected.organizationId,
          categoryType: targetType,
        }),
      });
      if (res.ok) {
        await loadCategories();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || 'Failed to move category');
      }
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    }
  };

  const handleRenameCategory = async (e: React.MouseEvent, catId: string) => {
    e.stopPropagation();
    if (!selected || !editingCatName.trim()) return;
    try {
      const res = await fetch('/api/item-categories', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: catId,
          organizationId: selected.organizationId,
          name: editingCatName.trim(),
        }),
      });
      if (res.ok) {
        setEditingCatId(null);
        setEditingCatName('');
        await loadCategories();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || 'Failed to rename category');
      }
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    }
  };

  const handleDeleteCategory = async (e: React.MouseEvent, cat: ItemCategory) => {
    e.stopPropagation();
    if (!selected) return;
    if ((cat.itemCount || 0) > 0 || (cat.subcategoryCount || 0) > 0) {
      alert(
        `Cannot delete "${cat.name}": it has ${cat.itemCount || 0} item(s) and ${cat.subcategoryCount || 0} subcategory(ies) mapped to it.\n\nIf this is a POS/Menu category, use the Move button (⇄) to move it to Sales & POS Categories instead.`
      );
      return;
    }
    if (!confirm(`Delete unused category "${cat.name}"?`)) return;
    try {
      const res = await fetch(
        `/api/item-categories?id=${encodeURIComponent(cat.id)}&organizationId=${encodeURIComponent(selected.organizationId)}`,
        { method: 'DELETE' }
      );
      if (res.ok) {
        if (selectedCategoryId === cat.id) setSelectedCategoryId(null);
        await loadCategories();
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || 'Cannot delete category');
      }
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    }
  };

  const handleCreateSubcategory = async () => {
    if (!newSubcatName.trim() || !selectedCategoryId) return;
    try {
      const res = await fetch('/api/item-subcategories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newSubcatName.trim(), categoryId: selectedCategoryId }),
      });
      if (res.ok) {
        setNewSubcatName('');
        await Promise.all([loadSubcategories(selectedCategoryId), loadCategories()]);
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(`Failed to create subcategory: ${errData.error || res.statusText}`);
      }
    } catch (e: any) {
      console.error(e);
      alert(`Error: ${e.message}`);
    }
  };

  const handleDeleteSubcategory = async (subcat: ItemSubcategory) => {
    if (!confirm(`Delete subcategory "${subcat.name}"?`)) return;
    try {
      const res = await fetch(`/api/item-subcategories?id=${encodeURIComponent(subcat.id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        if (selectedCategoryId) {
          await Promise.all([loadSubcategories(selectedCategoryId), loadCategories()]);
        }
      } else {
        const errData = await res.json().catch(() => ({}));
        alert(errData.error || 'Cannot delete subcategory');
      }
    } catch (err: any) {
      alert(`Error: ${err.message}`);
    }
  };

  const selectedCategory = filteredCategories.find(c => c.id === selectedCategoryId);

  return (
    <div style={{ marginTop: '0.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
        <div>
          <h3 style={{ fontSize: '1.1rem', margin: '0 0 0.25rem 0' }}>Item Classification</h3>
          <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>
            Keep Purchasing cost-tracking categories separate from Sales &amp; POS menu groups.
          </p>
        </div>

        {/* Category Type Tabs */}
        <div style={{ display: 'inline-flex', backgroundColor: '#f1f5f9', padding: '4px', borderRadius: '8px', gap: '4px' }}>
          <button
            type="button"
            onClick={() => setActiveTab('PROCUREMENT')}
            style={{
              padding: '0.45rem 0.9rem',
              borderRadius: '6px',
              border: 'none',
              cursor: 'pointer',
              fontSize: '0.825rem',
              fontWeight: activeTab === 'PROCUREMENT' ? 600 : 500,
              backgroundColor: activeTab === 'PROCUREMENT' ? '#ffffff' : 'transparent',
              color: activeTab === 'PROCUREMENT' ? '#0f172a' : '#64748b',
              boxShadow: activeTab === 'PROCUREMENT' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
            }}
          >
            Purchasing Cost ({procurementCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('MENU')}
            style={{
              padding: '0.45rem 0.9rem',
              borderRadius: '6px',
              border: 'none',
              cursor: 'pointer',
              fontSize: '0.825rem',
              fontWeight: activeTab === 'MENU' ? 600 : 500,
              backgroundColor: activeTab === 'MENU' ? '#ffffff' : 'transparent',
              color: activeTab === 'MENU' ? '#0f172a' : '#64748b',
              boxShadow: activeTab === 'MENU' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
            }}
          >
            Sales &amp; POS Menu ({menuCount})
          </button>
        </div>
      </div>

      <div
        style={{
          marginBottom: '1rem',
          padding: '0.65rem 0.9rem',
          borderRadius: '6px',
          backgroundColor: activeTab === 'PROCUREMENT' ? '#eff6ff' : '#f8fafc',
          border: `1px solid ${activeTab === 'PROCUREMENT' ? '#bfdbfe' : '#e2e8f0'}`,
          fontSize: '0.8rem',
          color: '#334155',
        }}
      >
        {activeTab === 'PROCUREMENT'
          ? 'Purchasing Cost categories appear in POs, Spot Purchases, and Purchasing Spend Reports (e.g. Food Cost, Operation Cost, Salary, Maintenance). Use ⇄ to move any POS/Menu category to Sales & POS without deleting items.'
          : 'Sales & POS Menu categories are synced from POS / TM Bill and used in Sales Item-Wise Reports (e.g. Fried Rice & Noodles, Dosa Items, Desserts).'}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
        {/* Main Categories Panel */}
        <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', backgroundColor: 'white', overflow: 'hidden' }}>
          <div style={{ padding: '1rem', backgroundColor: '#f8fafc', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>
              {activeTab === 'PROCUREMENT' ? 'Purchasing Categories' : 'Sales & POS Categories'}
            </h4>
            {loading && <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Loading...</span>}
          </div>

          <div style={{ padding: '1rem', borderBottom: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                value={newCatName}
                onChange={e => setNewCatName(e.target.value)}
                placeholder={activeTab === 'PROCUREMENT' ? 'e.g. Food Cost, Maintenance' : 'e.g. Starters, Beverages'}
                style={{ flex: 1, minWidth: '140px', padding: '0.5rem', border: '1px solid #e2e8f0', borderRadius: '4px' }}
                onKeyDown={e => e.key === 'Enter' && handleCreateCategory()}
              />
              <button
                type="button"
                onClick={handleCreateCategory}
                style={{ padding: '0.5rem 1rem', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
              >
                <Plus size={16} /> Add
              </button>
            </div>
          </div>

          <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: '340px', overflowY: 'auto' }}>
            {filteredCategories.map(cat => {
              const isSelected = selectedCategoryId === cat.id;
              const isEditing = editingCatId === cat.id;
              const isUnused = (cat.itemCount || 0) === 0 && (cat.subcategoryCount || 0) === 0;

              return (
                <li
                  key={cat.id}
                  onClick={() => setSelectedCategoryId(cat.id)}
                  style={{
                    padding: '0.65rem 1rem',
                    borderBottom: '1px solid #f1f5f9',
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '0.5rem',
                    backgroundColor: isSelected ? '#eff6ff' : 'transparent',
                    borderLeft: isSelected ? '3px solid #3b82f6' : '3px solid transparent',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1 }}>
                    <Tag size={15} style={{ color: isSelected ? '#3b82f6' : '#94a3b8', flexShrink: 0 }} />
                    {isEditing ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flex: 1 }} onClick={e => e.stopPropagation()}>
                        <input
                          type="text"
                          value={editingCatName}
                          onChange={e => setEditingCatName(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') handleRenameCategory(e as any, cat.id);
                            if (e.key === 'Escape') {
                              setEditingCatId(null);
                              setEditingCatName('');
                            }
                          }}
                          autoFocus
                          style={{ flex: 1, padding: '0.25rem 0.4rem', border: '1px solid #93c5fd', borderRadius: '4px', fontSize: '0.85rem' }}
                        />
                        <button
                          type="button"
                          onClick={e => handleRenameCategory(e, cat.id)}
                          title="Save name"
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#16a34a', padding: '0.2rem' }}
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={e => {
                            e.stopPropagation();
                            setEditingCatId(null);
                            setEditingCatName('');
                          }}
                          title="Cancel"
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: '0.2rem' }}
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <>
                        <span
                          style={{
                            fontWeight: isSelected ? 600 : 400,
                            color: isSelected ? '#1e40af' : 'inherit',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {cat.name}
                        </span>
                        <span
                          style={{
                            fontSize: '0.7rem',
                            padding: '1px 6px',
                            borderRadius: '999px',
                            backgroundColor: isUnused ? '#f1f5f9' : '#e0f2fe',
                            color: isUnused ? '#64748b' : '#0369a1',
                            whiteSpace: 'nowrap',
                            flexShrink: 0,
                          }}
                        >
                          {isUnused ? 'Unused' : `${cat.itemCount || 0} items`}
                        </span>
                      </>
                    )}
                  </div>

                  {!isEditing && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
                      <button
                        type="button"
                        onClick={e => handleMoveCategory(e, cat)}
                        title={
                          activeTab === 'PROCUREMENT'
                            ? 'Move to Sales & POS Categories'
                            : 'Move to Purchasing Categories'
                        }
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
                      >
                        <ArrowRightLeft size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          setEditingCatId(cat.id);
                          setEditingCatName(cat.name);
                        }}
                        title="Rename category"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={e => handleDeleteCategory(e, cat)}
                        title={isUnused ? 'Delete unused category' : `In use (${cat.itemCount || 0} items, ${cat.subcategoryCount || 0} subcats)`}
                        style={{
                          background: 'none',
                          border: 'none',
                          cursor: isUnused ? 'pointer' : 'not-allowed',
                          color: isUnused ? '#ef4444' : '#cbd5e1',
                          padding: '0.25rem',
                          display: 'flex',
                          alignItems: 'center',
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                      <ChevronRight size={16} style={{ color: '#cbd5e1' }} />
                    </div>
                  )}
                </li>
              );
            })}
            {filteredCategories.length === 0 && (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                No {activeTab === 'PROCUREMENT' ? 'purchasing' : 'sales & POS'} categories defined.
              </div>
            )}
          </ul>
        </div>

        {/* Subcategories Panel */}
        <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', backgroundColor: 'white', overflow: 'hidden' }}>
          <div style={{ padding: '1rem', backgroundColor: '#f8fafc', borderBottom: '1px solid var(--border-color)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h4 style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>
              {selectedCategory ? `Subcategories under ${selectedCategory.name}` : 'Subcategories'}
            </h4>
          </div>

          <div style={{ padding: '1rem', borderBottom: '1px solid var(--border-color)' }}>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                value={newSubcatName}
                onChange={e => setNewSubcatName(e.target.value)}
                placeholder="e.g. Vegetables"
                disabled={!selectedCategoryId}
                style={{ flex: 1, padding: '0.5rem', border: '1px solid #e2e8f0', borderRadius: '4px', backgroundColor: !selectedCategoryId ? '#f8fafc' : 'white' }}
                onKeyDown={e => e.key === 'Enter' && handleCreateSubcategory()}
              />
              <button
                type="button"
                onClick={handleCreateSubcategory}
                disabled={!selectedCategoryId}
                style={{ padding: '0.5rem 1rem', backgroundColor: selectedCategoryId ? '#3b82f6' : '#94a3b8', color: 'white', border: 'none', borderRadius: '4px', cursor: selectedCategoryId ? 'pointer' : 'not-allowed', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
              >
                <Plus size={16} /> Add
              </button>
            </div>
          </div>

          <ul style={{ listStyle: 'none', margin: 0, padding: 0, maxHeight: '340px', overflowY: 'auto' }}>
            {selectedCategoryId &&
              subcategories[selectedCategoryId]?.map(subcat => (
                <li
                  key={subcat.id}
                  style={{
                    padding: '0.75rem 1rem',
                    borderBottom: '1px solid #f1f5f9',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '0.5rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <CheckCircle2 size={14} style={{ color: '#10b981' }} />
                    <span>{subcat.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteSubcategory(subcat)}
                    title="Delete unused subcategory"
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#94a3b8', padding: '0.25rem', display: 'flex', alignItems: 'center' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            {(!selectedCategoryId || !subcategories[selectedCategoryId] || subcategories[selectedCategoryId].length === 0) && (
              <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
                {!selectedCategoryId ? 'Select a category to view subcategories.' : 'No subcategories defined for this category.'}
              </div>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
