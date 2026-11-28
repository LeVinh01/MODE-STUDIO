<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ProductListResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $productMainImage = $this->relationLoaded('images')
            ? $this->images->first(fn($img) => $img->color_id === null && (bool) $img->is_main)
            : null;

        // available_colors lọc trùng màu từ variants active đã eager load
        $availableColors = [];
        $colors = [];
        if ($this->relationLoaded('variants')) {
            $imagesByColor = $this->relationLoaded('images')
                ? $this->images->whereNotNull('color_id')->groupBy('color_id')
                : collect();

            $uniqueVariants = $this->variants
                ->filter(fn($v) => (bool) $v->is_active && $v->color)
                ->unique('color_id')
                ->values();

            $availableColors = $uniqueVariants->map(fn($v) => [
                'id'       => $v->color->id,
                'name'     => $v->color->name,
                'hex_code' => $v->color->hex_code,
            ])->all();

            $colors = $uniqueVariants->take(8)->map(function ($v) use ($imagesByColor, $productMainImage) {
                $c = $v->color;
                $colorImages = $imagesByColor->get($c->id);
                $selectedImg = $colorImages?->first(fn($img) => (bool) $img->is_main)
                    ?? $colorImages?->first()
                    ?? $productMainImage;

                return [
                    'name'      => $c->name,
                    'hex'       => $c->hex_code,
                    'image_url' => $selectedImg?->image_url,
                ];
            })->all();
        }

        // Tính in_stock từ variants active đã load hoặc total_stock nếu dùng withSum
        $inStock = false;
        if (isset($this->total_stock)) {
            $inStock = ((int) $this->total_stock) > 0;
        } elseif ($this->relationLoaded('variants')) {
            $inStock = $this->variants
                ->filter(fn($v) => (bool) $v->is_active)
                ->sum('stock_quantity') > 0;
        }

        return [
            'id'               => $this->id,
            'name'             => $this->name,
            'slug'             => $this->slug,
            'base_price'       => (int) $this->base_price,
            'compare_at_price' => $this->compare_at_price !== null ? (int) $this->compare_at_price : null,
            'is_featured'      => (bool) $this->is_featured,
            'in_stock'         => $inStock,
            'published_at'     => $this->published_at?->toISOString(),
            'category'         => $this->whenLoaded('category', function () {
                return [
                    'id'   => $this->category->id,
                    'name' => $this->category->name,
                    'slug' => $this->category->slug,
                ];
            }),
            'brand'            => $this->whenLoaded('brand', function () {
                return $this->brand ? [
                    'id'   => $this->brand->id,
                    'name' => $this->brand->name,
                    'slug' => $this->brand->slug,
                ] : null;
            }),
            'main_image'       => $this->relationLoaded('images')
                ? ($productMainImage ? [
                    'url'      => $productMainImage->image_url,
                    'alt_text' => $productMainImage->alt_text,
                ] : null)
                : $this->whenLoaded('mainImage', function () {
                    return $this->mainImage ? [
                        'url'      => $this->mainImage->image_url,
                        'alt_text' => $this->mainImage->alt_text,
                    ] : null;
                }),
            'available_colors' => $availableColors,
            'colors'           => $colors,
        ];
    }
}
