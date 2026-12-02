<?php

namespace App\Models;

use App\Enums\ProductGender;
use App\Enums\ProductStatus;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

class Product extends Model
{
    use SoftDeletes;

    protected $fillable = [
        'category_id',
        'brand_id',
        'cover_image_id',
        'name',
        'slug',
        'description',
        'material',
        'gender',
        'base_price',
        'compare_at_price',
        'status',
        'is_featured',
        'published_at',
    ];

    protected $casts = [
        'cover_image_id'   => 'integer',
        'gender'           => ProductGender::class,
        'status'           => ProductStatus::class,
        'base_price'       => 'integer',
        'compare_at_price' => 'integer',
        'is_featured'      => 'boolean',
        'published_at'     => 'datetime',
    ];

    public function category(): BelongsTo
    {
        return $this->belongsTo(Category::class);
    }

    public function brand(): BelongsTo
    {
        return $this->belongsTo(Brand::class);
    }

    public function variants(): HasMany
    {
        return $this->hasMany(ProductVariant::class);
    }

    public function coverImage(): BelongsTo
    {
        return $this->belongsTo(ProductImage::class, 'cover_image_id');
    }

    public function images(): HasMany
    {
        return $this->hasMany(ProductImage::class)
            ->orderByDesc('is_main')
            ->orderBy('sort_order', 'asc')
            ->orderBy('id', 'asc');
    }

    // Ảnh chính (ưu tiên ảnh chung của sản phẩm, sau đó is_main DESC, sort_order ASC, id ASC)
    public function mainImage(): HasOne
    {
        return $this->hasOne(ProductImage::class)
            ->orderByRaw('CASE WHEN color_id IS NULL THEN 0 ELSE 1 END ASC')
            ->orderByDesc('is_main')
            ->orderBy('sort_order', 'asc')
            ->orderBy('id', 'asc');
    }

    /**
     * Resolve the designated cover image safely (must belong to this product),
     * falling back to loaded mainImage or deterministic first image.
     */
    public function resolveCoverImage(): ?ProductImage
    {
        if ($this->relationLoaded('coverImage') && $this->coverImage) {
            if ((int) $this->coverImage->product_id === (int) $this->id) {
                return $this->coverImage;
            }
        }

        if ($this->relationLoaded('mainImage') && $this->mainImage) {
            return $this->mainImage;
        }

        if ($this->relationLoaded('images') && $this->images->isNotEmpty()) {
            return $this->images
                ->sort(function (ProductImage $a, ProductImage $b): int {
                    $aNull = $a->color_id === null ? 0 : 1;
                    $bNull = $b->color_id === null ? 0 : 1;
                    if ($aNull !== $bNull) {
                        return $aNull <=> $bNull;
                    }
                    $aMain = $a->is_main ? 1 : 0;
                    $bMain = $b->is_main ? 1 : 0;
                    if ($aMain !== $bMain) {
                        return $bMain <=> $aMain;
                    }
                    if ((int) $a->sort_order !== (int) $b->sort_order) {
                        return (int) $a->sort_order <=> (int) $b->sort_order;
                    }
                    return (int) $a->id <=> (int) $b->id;
                })
                ->first();
        }

        return null;
    }

    /**
     * Assign cover_image_id ensuring the referenced image belongs to this product.
     */
    public function assignCoverImage(?int $imageId): void
    {
        if ($imageId === null) {
            $this->update(['cover_image_id' => null]);
            return;
        }

        $belongs = ProductImage::where('id', $imageId)
            ->where('product_id', $this->id)
            ->exists();

        if (!$belongs) {
            throw new \InvalidArgumentException('Cover image must belong to the same product.');
        }

        $this->update(['cover_image_id' => $imageId]);
    }

    public function orderItems(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }
}
