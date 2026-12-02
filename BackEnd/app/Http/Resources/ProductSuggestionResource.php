<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ProductSuggestionResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $cover = $this->resolveCoverImage();
        $thumbnail = $cover?->image_url;

        return [
            'id'        => $this->id,
            'name'      => $this->name,
            'slug'      => $this->slug,
            'thumbnail' => $thumbnail,
            'price'     => (int) $this->base_price,
        ];
    }
}
