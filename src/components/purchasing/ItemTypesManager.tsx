"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useSessionView } from "@/components/AppShell";
import { Plus, Trash2, Edit2, Check, X, Power } from "lucide-react";

interface ItemTypeRecord {
  id: string;
  code: string;
  name: string;
  categoryType: "PROCUREMENT" | "MENU";
  isSystem: boolean;
  isActive: boolean;
}

export function ItemTypesManager() {
  const { selected } = useSessionView();
  const [itemTypes, setItemTypes] = useState<ItemTypeRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const [newName, setNewName] = useState("");
  const [newCategoryType, setNewCategoryType] = useState<"PROCUREMENT" | "MENU">("PROCUREMENT");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editCategoryType, setEditCategoryType] = useState<"PROCUREMENT" | "MENU">("PROCUREMENT");

  const loadItemTypes = useCallback(async () => {
    if (!selected) return;
    try {
      setLoading(true);
      const res = await fetch(`/api/item-types?organizationId=${selected.organizationId}`);
      if (res.ok) {
        const data = await res.json();
        setItemTypes(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [selected]);

  useEffect(() => {
    loadItemTypes();
  }, [loadItemTypes]);

  const handleCreate = async () => {
    if (!newName.trim() || !selected) return;
    try {
      const res = await fetch("/api/item-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          organizationId: selected.organizationId,
          name: newName.trim(),
          categoryType: newCategoryType,
        }),
      });
      if (res.ok) {
        setNewName("");
        await loadItemTypes();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Failed to create item type");
      }
    } catch (e) {
      console.error(e);
    }
  };

  const startEdit = (t: ItemTypeRecord) => {
    setEditingId(t.id);
    setEditName(t.name);
    setEditCategoryType(t.categoryType);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim() || !selected) return;
    try {
      const res = await fetch("/api/item-types", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          organizationId: selected.organizationId,
          name: editName.trim(),
          categoryType: editCategoryType,
        }),
      });
      if (res.ok) {
        setEditingId(null);
        await loadItemTypes();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Failed to update item type");
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleActive = async (t: ItemTypeRecord) => {
    if (!selected) return;
    try {
      const res = await fetch("/api/item-types", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: t.id,
          organizationId: selected.organizationId,
          isActive: !t.isActive,
        }),
      });
      if (res.ok) {
        await loadItemTypes();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Failed to update status");
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleDelete = async (t: ItemTypeRecord) => {
    if (!selected) return;
    if (!window.confirm(`Delete item type "${t.name}"?`)) return;
    try {
      const res = await fetch(
        `/api/item-types?id=${encodeURIComponent(t.id)}&organizationId=${encodeURIComponent(selected.organizationId)}`,
        { method: "DELETE" }
      );
      if (res.ok) {
        await loadItemTypes();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || "Failed to delete item type");
      }
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div style={{ marginTop: "2rem" }}>
      <h2 style={{ fontSize: "1.25rem", fontWeight: 600, marginBottom: "0.5rem" }}>
        Item Types Management
      </h2>
      <p style={{ color: "var(--text-secondary)", marginBottom: "1rem", fontSize: "0.9rem" }}>
        Add, edit, or deactivate Item Types. Built-in system types and types mapped to existing items cannot be deleted.
      </p>

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "1rem", borderBottom: "1px solid var(--border-color)" }}>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Retail / Buy & Sell"
              style={{ flex: 1, minWidth: "180px", padding: "0.5rem", border: "1px solid #e2e8f0", borderRadius: "4px" }}
              onKeyDown={(e) => e.key === "Enter" && handleCreate()}
            />
            <select
              value={newCategoryType}
              onChange={(e) => setNewCategoryType(e.target.value as "PROCUREMENT" | "MENU")}
              style={{ padding: "0.5rem", border: "1px solid #e2e8f0", borderRadius: "4px", backgroundColor: "white" }}
              title="Category Group"
            >
              <option value="PROCUREMENT">Purchasing Categories (Raw / Consumable / Expense)</option>
              <option value="MENU">Sales &amp; POS Categories (Product / Menu Item)</option>
            </select>
            <button
              onClick={handleCreate}
              style={{
                padding: "0.5rem 1rem",
                backgroundColor: "#3b82f6",
                color: "white",
                border: "none",
                borderRadius: "4px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "0.25rem",
              }}
            >
              <Plus size={16} /> Add Item Type
            </button>
          </div>
        </div>

        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {itemTypes.map((t) => (
            <li
              key={t.id}
              style={{
                padding: "0.75rem 1rem",
                borderBottom: "1px solid #f1f5f9",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "0.75rem",
                opacity: t.isActive ? 1 : 0.6,
              }}
            >
              {editingId === t.id ? (
                <div style={{ display: "flex", gap: "0.5rem", flex: 1, flexWrap: "wrap" }}>
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    style={{ flex: 1, minWidth: "160px", padding: "0.35rem 0.5rem", border: "1px solid #cbd5e1", borderRadius: "4px" }}
                  />
                  <select
                    value={editCategoryType}
                    onChange={(e) => setEditCategoryType(e.target.value as "PROCUREMENT" | "MENU")}
                    style={{ padding: "0.35rem 0.5rem", border: "1px solid #cbd5e1", borderRadius: "4px", backgroundColor: "white" }}
                  >
                    <option value="PROCUREMENT">Purchasing Categories</option>
                    <option value="MENU">Sales &amp; POS Categories</option>
                  </select>
                  <button
                    onClick={() => handleSaveEdit(t.id)}
                    style={{ padding: "0.35rem 0.6rem", backgroundColor: "#10b981", color: "white", border: "none", borderRadius: "4px", cursor: "pointer" }}
                    title="Save"
                  >
                    <Check size={15} />
                  </button>
                  <button
                    onClick={() => setEditingId(null)}
                    style={{ padding: "0.35rem 0.6rem", backgroundColor: "#e2e8f0", color: "#334155", border: "none", borderRadius: "4px", cursor: "pointer" }}
                    title="Cancel"
                  >
                    <X size={15} />
                  </button>
                </div>
              ) : (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 500 }}>{t.name}</span>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        padding: "0.15rem 0.45rem",
                        borderRadius: "4px",
                        backgroundColor: "#f1f5f9",
                        color: "#475569",
                        fontFamily: "monospace",
                      }}
                    >
                      {t.code}
                    </span>
                    <span
                      style={{
                        fontSize: "0.72rem",
                        padding: "0.15rem 0.45rem",
                        borderRadius: "4px",
                        backgroundColor: t.categoryType === "MENU" ? "#dbeafe" : "#fef3c7",
                        color: t.categoryType === "MENU" ? "#1e40af" : "#92400e",
                      }}
                    >
                      {t.categoryType === "MENU" ? "Sales & POS" : "Purchasing"}
                    </span>
                    {t.isSystem && (
                      <span
                        style={{
                          fontSize: "0.7rem",
                          padding: "0.15rem 0.4rem",
                          borderRadius: "4px",
                          backgroundColor: "#e2e8f0",
                          color: "#475569",
                        }}
                      >
                        System
                      </span>
                    )}
                    {!t.isActive && (
                      <span
                        style={{
                          fontSize: "0.7rem",
                          padding: "0.15rem 0.4rem",
                          borderRadius: "4px",
                          backgroundColor: "#fee2e2",
                          color: "#991b1b",
                        }}
                      >
                        Inactive
                      </span>
                    )}
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
                    <button
                      onClick={() => startEdit(t)}
                      style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", padding: "0.25rem" }}
                      title="Edit Item Type"
                    >
                      <Edit2 size={15} />
                    </button>
                    {!t.isSystem && (
                      <>
                        <button
                          onClick={() => handleToggleActive(t)}
                          style={{
                            background: "none",
                            border: "none",
                            color: t.isActive ? "#f59e0b" : "#10b981",
                            cursor: "pointer",
                            padding: "0.25rem",
                          }}
                          title={t.isActive ? "Deactivate" : "Activate"}
                        >
                          <Power size={15} />
                        </button>
                        <button
                          onClick={() => handleDelete(t)}
                          style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer", padding: "0.25rem" }}
                          title="Delete Item Type"
                        >
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
          {itemTypes.length === 0 && !loading && (
            <li style={{ padding: "1.5rem", textAlign: "center", color: "var(--text-secondary)" }}>
              No item types found.
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}
