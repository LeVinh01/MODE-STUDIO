<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class AdminStockReceiptRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Quyền Admin được kiểm soát ở route middleware.
        return true;
    }

    public function rules(): array
    {
        return [
            'supplier_name' => [
                'required',
                'string',
                'max:150',
            ],

            'note' => [
                'nullable',
                'string',
            ],

            'idempotency_key' => [
                'nullable',
                'string',
                'max:64',
            ],

            'items' => [
                'required',
                'array',
                'min:1',
                'max:100',
            ],

            'items.*' => [
                'required',
                'array:variant_id,quantity,unit_cost',
            ],

            'items.*.variant_id' => [
                'required',
                'integer',
                'distinct',
                Rule::exists('product_variants', 'id')
                    ->whereNull('deleted_at'),
            ],

            'items.*.quantity' => [
                'required',
                'integer',
                'min:1',
                'max:1000000',
            ],

            'items.*.unit_cost' => [
                'required',
                'integer',
                'min:0',
                'max:999999999999',
            ],
        ];
    }

    public function messages(): array
    {
        return [
            'supplier_name.required' => 'Vui lòng nhập tên nhà cung cấp.',
            'supplier_name.max' => 'Tên nhà cung cấp tối đa 150 ký tự.',

            'items.required' => 'Phiếu nhập phải có ít nhất một sản phẩm.',
            'items.min' => 'Phiếu nhập phải có ít nhất một sản phẩm.',
            'items.max' => 'Một phiếu nhập tối đa 100 dòng sản phẩm.',

            'items.*.variant_id.required' => 'Vui lòng chọn biến thể sản phẩm.',
            'items.*.variant_id.exists' => 'Biến thể không tồn tại hoặc đã bị xóa.',
            'items.*.variant_id.distinct' => 'Không được nhập trùng biến thể trong cùng một phiếu.',

            'items.*.quantity.required' => 'Vui lòng nhập số lượng.',
            'items.*.quantity.integer' => 'Số lượng phải là số nguyên.',
            'items.*.quantity.min' => 'Số lượng nhập tối thiểu là 1.',
            'items.*.quantity.max' => 'Số lượng nhập vượt quá giới hạn.',

            'items.*.unit_cost.required' => 'Vui lòng nhập đơn giá nhập.',
            'items.*.unit_cost.integer' => 'Đơn giá nhập phải là số nguyên.',
            'items.*.unit_cost.min' => 'Đơn giá nhập không được âm.',
        ];
    }
}