<?php

namespace App\Http\Requests\Admin;

use Illuminate\Foundation\Http\FormRequest;

class AdminStockReceiptCsvRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Quyền Admin được kiểm soát ở route middleware.
        return true;
    }

    public function rules(): array
    {
        $isImport = $this->routeIs('admin.stock.receipts.csv.import')
            || str_ends_with($this->path(), 'csv/import');

        $rules = [
            'file' => [
                'required',
                'file',
                'mimes:csv,txt',
                'max:2048',
            ],
        ];

        if ($isImport) {
            $rules['supplier_name'] = ['required', 'string', 'max:150'];
            $rules['note'] = ['nullable', 'string'];
            $rules['idempotency_key'] = ['nullable', 'string', 'max:64'];
        }

        return $rules;
    }

    public function messages(): array
    {
        return [
            'file.required' => 'Vui lòng chọn file CSV cần nhập.',
            'file.file' => 'Tệp tải lên không hợp lệ.',
            'file.mimes' => 'Chỉ chấp nhận file định dạng CSV (.csv hoặc .txt).',
            'file.max' => 'Dung lượng file CSV tối đa 2MB.',

            'supplier_name.required' => 'Vui lòng nhập tên nhà cung cấp.',
            'supplier_name.max' => 'Tên nhà cung cấp tối đa 150 ký tự.',
            'idempotency_key.max' => 'Mã chống gửi trùng không hợp lệ.',
        ];
    }
}
