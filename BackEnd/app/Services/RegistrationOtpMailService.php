<?php

namespace App\Services;

use App\Mail\RegistrationOtpMail;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

class RegistrationOtpMailService
{
    /**
     * Gửi email OTP xác thực đăng ký qua hàng đợi (queue) an toàn và không gây lỗi response
     */
    public function sendRegistrationOtp(User $user, string $otpCode, int $expiresInMinutes = 10): bool
    {
        try {
            $mailable = (new RegistrationOtpMail($user, $otpCode, $expiresInMinutes))->afterCommit();

            Mail::to($user->email)->queue($mailable);

            return true;
        } catch (Throwable $e) {
            report($e);
            Log::warning('Failed to enqueue registration OTP email', [
                'user_id' => $user->id,
                'email'   => $user->email,
                'error'   => $e->getMessage(),
            ]);

            return false;
        }
    }
}
