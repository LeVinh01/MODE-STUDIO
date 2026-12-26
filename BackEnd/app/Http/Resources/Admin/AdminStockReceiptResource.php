<?php

namespace App\Http\Resources\Admin;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class AdminStockReceiptResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'receipt_code' => $this->receipt_code,
            'supplier_name' => $this->supplier_name,
            'note' => $this->note,

            'creator' => $this->whenLoaded('creator', function () {
                return $this->creator ? [
                    'id' => $this->creator->id,
                    'full_name' => $this->creator->full_name,
                    'email' => $this->creator->email,
                    'role' => $this->creator->role,
                ] : null;
            }),

            'items_count' => $this->whenCounted('items'),

            'items' => $this->whenLoaded('items', function () {
                return $this->items->map(function ($item) {
                    $quantity = (int) $item->quantity;
                    $unitCost = (int) $item->unit_cost;

                    return [
                        'id' => $item->id,
                        'variant_id' => $item->variant_id,
                        'product_name' => $item->product_name,
                        'sku' => $item->sku,
                        'color_name' => $item->color_name,
                        'size_name' => $item->size_name,
                        'quantity' => $quantity,
                        'unit_cost' => $unitCost,
                        'line_total' => $quantity * $unitCost,
                    ];
                });
            }),

            'created_at' => $this->created_at?->toISOString(),
        ];
    }
}