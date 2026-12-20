<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class VerifyRegistrationOtpRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Chuẩn hóa dữ liệu trước khi validate
     */
    protected function prepareForValidation(): void
    {
        $mergeData = [];

        if ($this->has('email') && is_string($this->input('email'))) {
            $mergeData['email'] = strtolower(trim($this->input('email')));
        }

        if ($this->has('code') && is_string($this->input('code'))) {
            $mergeData['code'] = trim($this->input('code'));
        }

        if (!empty($mergeData)) {
            $this->merge($mergeData);
        }
    }

    /**
     * @return array<string, \Illuminate\Contracts\Validation\ValidationRule|array<mixed>|string>
     */
    public function rules(): array
    {
        return [
            'email' => ['required', 'string', 'email', 'max:150'],
            'code'  => ['required', 'string', 'digits:6'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'email.required' => 'Email là bắt buộc.',
            'email.string'   => 'Email phải là chuỗi ký tự.',
            'email.email'    => 'Email không đúng định dạng.',
            'email.max'      => 'Email không được vượt quá 150 ký tự.',
            'code.required'  => 'Vui lòng nhập mã OTP xác thực.',
            'code.string'    => 'Mã OTP phải là chuỗi ký tự.',
            'code.digits'    => 'Mã OTP phải gồm đúng 6 chữ số.',
        ];
    }
}
