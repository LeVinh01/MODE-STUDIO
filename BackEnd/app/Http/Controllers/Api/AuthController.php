<?php

namespace App\Http\Controllers\Api;

use App\Enums\UserStatus;
use App\Http\Controllers\Controller;
use App\Http\Requests\ForgotPasswordRequest;
use App\Http\Requests\LoginRequest;
use App\Http\Requests\RegisterRequest;
use App\Http\Requests\ResendRegistrationOtpRequest;
use App\Http\Requests\ResetPasswordRequest;
use App\Http\Requests\UpdatePasswordRequest;
use App\Http\Requests\UpdateProfileRequest;
use App\Http\Requests\VerifyRegistrationOtpRequest;
use App\Http\Resources\UserResource;
use App\Models\Role;
use App\Models\User;
use App\Services\PasswordResetMailService;
use App\Services\RegistrationOtpMailService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;

class AuthController extends Controller
{
    private const OTP_EXPIRES_MINUTES = 10;
    private const OTP_RESEND_COOLDOWN_SECONDS = 60;
    private const OTP_MAX_ATTEMPTS = 5;

    /**
     * Đăng ký tài khoản khách hàng mới và gửi mã OTP xác thực email
     */
    public function register(RegisterRequest $request, RegistrationOtpMailService $otpMailService): JsonResponse
    {
        $validated = $request->validated();

        $customerRole = Role::where('name', 'customer')->firstOrFail();

        $otpCode = $this->generateOtpCode();
        $now = now();

        $user = DB::transaction(function () use ($validated, $customerRole, $otpCode, $now): User {
            $user = User::create([
                'full_name'         => $validated['full_name'],
                'email'             => $validated['email'],
                'phone'             => $validated['phone'] ?? null,
                'password'          => $validated['password'],
                'role_id'           => $customerRole->id,
                'status'            => UserStatus::Active,
                'email_verified_at' => null,
            ]);

            $user->forceFill([
                'verification_code_hash'       => Hash::make($otpCode),
                'verification_code_sent_at'    => $now,
                'verification_code_expires_at' => $now->copy()->addMinutes(self::OTP_EXPIRES_MINUTES),
            ])->save();

            return $user;
        });

        Cache::forget($this->otpAttemptsCacheKey($user->id));

        $otpMailService->sendRegistrationOtp($user, $otpCode, self::OTP_EXPIRES_MINUTES);

        return response()->json([
            'message'               => 'Đăng ký thành công. Vui lòng nhập mã OTP gồm 6 chữ số đã được gửi đến email của bạn.',
            'requires_verification' => true,
            'email'                 => $user->email,
            'expires_in'            => self::OTP_EXPIRES_MINUTES * 60,
            'resend_available_in'   => self::OTP_RESEND_COOLDOWN_SECONDS,
        ], 201);
    }

    /**
     * Xác minh mã OTP đăng ký, kích hoạt email và cấp Sanctum token
     * POST /api/auth/register/verify
     */
    public function verifyRegistrationOtp(VerifyRegistrationOtpRequest $request): JsonResponse
    {
        $validated = $request->validated();
        $email = $validated['email'];
        $code = $validated['code'];

        return DB::transaction(function () use ($email, $code): JsonResponse {
            $user = User::with('role')->where('email', $email)->lockForUpdate()->first();

            if (!$user) {
                return response()->json([
                    'message' => 'Mã OTP không hợp lệ hoặc đã hết hạn.',
                    'code'    => 'OTP_INVALID',
                ], 422);
            }

            $userStatus = $user->status instanceof UserStatus ? $user->status->value : (string) $user->status;
            if ($userStatus === 'locked') {
                return response()->json([
                    'message' => 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.',
                ], 403);
            }

            if ($user->email_verified_at !== null) {
                return response()->json([
                    'message' => 'Email này đã được xác thực. Vui lòng đăng nhập.',
                    'code'    => 'EMAIL_ALREADY_VERIFIED',
                ], 422);
            }

            $attemptsKey = $this->otpAttemptsCacheKey($user->id);

            if (!$user->verification_code_hash || !$user->verification_code_expires_at) {
                return response()->json([
                    'message' => 'Mã OTP không tồn tại hoặc đã bị vô hiệu hóa. Vui lòng yêu cầu gửi lại mã mới.',
                    'code'    => 'OTP_INVALID',
                ], 422);
            }

            if ($user->verification_code_expires_at->isPast()) {
                $user->forceFill([
                    'verification_code_hash'       => null,
                    'verification_code_sent_at'    => null,
                    'verification_code_expires_at' => null,
                ])->save();
                Cache::forget($attemptsKey);

                return response()->json([
                    'message' => 'Mã OTP đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.',
                    'code'    => 'OTP_EXPIRED',
                ], 422);
            }

            if (!Hash::check($code, $user->verification_code_hash)) {
                $attempts = (int) Cache::get($attemptsKey, 0) + 1;

                if ($attempts >= self::OTP_MAX_ATTEMPTS) {
                    $user->forceFill([
                        'verification_code_hash'       => null,
                        'verification_code_sent_at'    => null,
                        'verification_code_expires_at' => null,
                    ])->save();
                    Cache::forget($attemptsKey);

                    return response()->json([
                        'message' => 'Bạn đã nhập sai mã OTP quá 5 lần. Mã hiện tại đã bị vô hiệu hóa, vui lòng yêu cầu gửi lại mã mới.',
                        'code'    => 'OTP_MAX_ATTEMPTS',
                    ], 422);
                }

                Cache::put($attemptsKey, $attempts, $user->verification_code_expires_at);
                $remaining = self::OTP_MAX_ATTEMPTS - $attempts;

                return response()->json([
                    'message'            => "Mã OTP không chính xác. Bạn còn {$remaining} lần thử.",
                    'code'               => 'OTP_INVALID',
                    'remaining_attempts' => $remaining,
                ], 422);
            }

            $user->forceFill([
                'email_verified_at'            => now(),
                'verification_code_hash'       => null,
                'verification_code_sent_at'    => null,
                'verification_code_expires_at' => null,
                'last_login_at'                => now(),
            ])->save();

            Cache::forget($attemptsKey);

            $token = $user->createToken('auth_token')->plainTextToken;

            return response()->json([
                'message' => 'Xác thực email thành công.',
                'user'    => new UserResource($user),
                'token'   => $token,
            ], 200);
        });
    }

    /**
     * Gửi lại mã OTP xác thực đăng ký (cooldown 60 giây)
     * POST /api/auth/register/resend
     */
    public function resendRegistrationOtp(ResendRegistrationOtpRequest $request, RegistrationOtpMailService $otpMailService): JsonResponse
    {
        $email = $request->validated('email');

        $genericResponse = response()->json([
            'message'             => 'Nếu email chưa được xác thực tồn tại trong hệ thống, chúng tôi đã gửi lại mã OTP.',
            'resend_available_in' => self::OTP_RESEND_COOLDOWN_SECONDS,
        ], 200);

        $user = User::where('email', $email)->first();

        if (!$user || $user->email_verified_at !== null) {
            return $genericResponse;
        }

        $userStatus = $user->status instanceof UserStatus ? $user->status->value : (string) $user->status;
        if ($userStatus === 'locked') {
            return $genericResponse;
        }

        $now = now();
        if ($user->verification_code_sent_at !== null) {
            $elapsed = (int) $user->verification_code_sent_at->diffInSeconds($now, false);
            if ($elapsed >= 0 && $elapsed < self::OTP_RESEND_COOLDOWN_SECONDS) {
                $retryAfter = self::OTP_RESEND_COOLDOWN_SECONDS - $elapsed;

                return response()->json([
                    'message'     => "Vui lòng đợi {$retryAfter} giây trước khi yêu cầu gửi lại mã OTP.",
                    'retry_after' => $retryAfter,
                ], 429, ['Retry-After' => (string) $retryAfter]);
            }
        }

        $otpCode = $this->generateOtpCode();

        $user->forceFill([
            'verification_code_hash'       => Hash::make($otpCode),
            'verification_code_sent_at'    => $now,
            'verification_code_expires_at' => $now->copy()->addMinutes(self::OTP_EXPIRES_MINUTES),
        ])->save();

        Cache::forget($this->otpAttemptsCacheKey($user->id));

        $otpMailService->sendRegistrationOtp($user, $otpCode, self::OTP_EXPIRES_MINUTES);

        return response()->json([
            'message'             => 'Mã OTP mới đã được gửi đến email của bạn.',
            'expires_in'          => self::OTP_EXPIRES_MINUTES * 60,
            'resend_available_in' => self::OTP_RESEND_COOLDOWN_SECONDS,
        ], 200);
    }

    private function generateOtpCode(): string
    {
        return str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
    }

    private function otpAttemptsCacheKey(int $userId): string
    {
        return "registration_otp_attempts:{$userId}";
    }

    /**
     * Đăng nhập người dùng và cấp token cá nhân
     */
    public function login(LoginRequest $request): JsonResponse
    {
        $credentials = $request->validated();

        // Hash giả lập để chạy Hash::check khi không tìm thấy email, chống timing attack
        $dummyHash = '$2y$12$e80yqZ6V6zI9yqZ6V6zI9u.wY0X8y0X8y0X8y0X8y0X8y0X8y0X8y';

        $user = User::with('role')->where('email', $credentials['email'])->first();

        if (!$user) {
            Hash::check($credentials['password'], $dummyHash);

            return response()->json([
                'message' => 'Thông tin đăng nhập không chính xác.',
            ], 401);
        }

        if (!Hash::check($credentials['password'], $user->password)) {
            return response()->json([
                'message' => 'Thông tin đăng nhập không chính xác.',
            ], 401);
        }

        // Kiểm tra tài khoản bị khóa
        $userStatus = $user->status instanceof UserStatus ? $user->status->value : (string) $user->status;
        if ($userStatus === 'locked') {
            return response()->json([
                'message' => 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.',
            ], 403);
        }
        // Từ chối đăng nhập nếu email chưa được xác thực
        if (!$user->email_verified_at) {
            return response()->json([
                'message' => 'Email chưa được xác thực. Vui lòng nhập mã OTP đã gửi đến email.',
                'code'    => 'EMAIL_NOT_VERIFIED',
            ], 403);
        }
        // Cập nhật thời điểm đăng nhập gần nhất
        $user->update(['last_login_at' => now()]);

        $token = $user->createToken('auth_token')->plainTextToken;

        return response()->json([
            'user'  => new UserResource($user),
            'token' => $token,
        ], 200);
    }

    /**
     * Đăng xuất và thu hồi đúng token hiện tại
     */
    public function logout(Request $request): JsonResponse
    {
        $request->user()->currentAccessToken()?->delete();

        return response()->json([
            'message' => 'Đăng xuất thành công.',
        ], 200);
    }

    /**
     * Lấy thông tin tài khoản đang đăng nhập
     */
    public function me(Request $request): JsonResponse
    {
        $user = $request->user()->loadMissing('role');

        return response()->json([
            'user' => new UserResource($user),
        ], 200);
    }

    /**
     * Cập nhật thông tin hồ sơ tài khoản (chỉ full_name và phone)
     */
    public function updateProfile(UpdateProfileRequest $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validated();

        $user->update([
            'full_name' => $validated['full_name'],
            'phone'     => $validated['phone'] ?? null,
        ]);

        return response()->json([
            'message' => 'Cập nhật thông tin tài khoản thành công.',
            'user'    => new UserResource($user->fresh()->loadMissing('role')),
        ], 200);
    }

    /**
     * Đổi mật khẩu tài khoản
     */
    public function updatePassword(UpdatePasswordRequest $request): JsonResponse
    {
        $user = $request->user();
        $validated = $request->validated();

        if (!Hash::check($validated['current_password'], $user->password)) {
            return response()->json([
                'message' => 'Dữ liệu không hợp lệ.',
                'errors'  => [
                    'current_password' => ['Mật khẩu hiện tại không chính xác.'],
                ],
            ], 422);
        }

        $user->update([
            'password' => $validated['password'],
        ]);

        // Thu hồi tất cả các token khác, giữ lại token hiện tại đang thao tác
        $currentTokenId = $user->currentAccessToken()?->id;
        if ($currentTokenId) {
            $user->tokens()->where('id', '!=', $currentTokenId)->delete();
        }

        return response()->json([
            'message' => 'Đổi mật khẩu thành công.',
        ], 200);
    }

    /**
     * Yêu cầu đặt lại mật khẩu (Gửi email chứa liên kết đặt lại mật khẩu)
     * POST /api/auth/forgot-password
     */
    public function forgotPassword(ForgotPasswordRequest $request, PasswordResetMailService $mailService): JsonResponse
    {
        $email = $request->validated('email');

        // Phản hồi chung giống hệt nhau để chống user enumeration
        $genericResponse = response()->json([
            'message' => 'Nếu email tồn tại trong hệ thống, chúng tôi đã gửi hướng dẫn đặt lại mật khẩu.',
        ], 200);

        $user = User::where('email', $email)->first();

        if (!$user) {
            return $genericResponse;
        }

        // Không gửi mail tới tài khoản khách hàng đang bị khóa (locked)
        $userStatus = $user->status instanceof UserStatus ? $user->status->value : (string) $user->status;
        if ($userStatus === 'locked') {
            return $genericResponse;
        }

        // Tạo token đặt lại mật khẩu qua Password broker của Laravel (thời hạn 60 phút theo config/auth.php)
        $token = Password::broker()->createToken($user);

        // Tạo đường dẫn liên kết đặt lại mật khẩu cho storefront
        $frontendUrl = (string) config('shop.frontend_url', 'http://localhost:5173');
        $resetUrl = rtrim($frontendUrl, '/') . '/reset-password?token=' . urlencode($token) . '&email=' . urlencode($user->email);

        // Gửi mail đồng bộ (synchronous) trong try/catch an toàn
        $mailService->sendPasswordResetMail($user, $token, $resetUrl);

        return $genericResponse;
    }

    /**
     * Xác thực token và đặt lại mật khẩu mới
     * POST /api/auth/reset-password
     */
    public function resetPassword(ResetPasswordRequest $request): JsonResponse
    {
        $validated = $request->validated();

        $credentials = [
            'email'                 => $validated['email'],
            'password'              => $validated['password'],
            'password_confirmation' => $validated['password_confirmation'],
            'token'                 => $validated['token'],
        ];

        $status = Password::broker()->reset(
            $credentials,
            function (User $user, string $password) {
                // Cập nhật mật khẩu mới (tự động hashed)
                $user->forceFill([
                    'password' => $password,
                ])->save();

                // Thu hồi tất cả Sanctum tokens của người dùng này (mọi thiết bị đều bị đăng xuất)
                $user->tokens()->delete();
            }
        );

        if ($status === Password::PASSWORD_RESET) {
            return response()->json([
                'message' => 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
            ], 200);
        }

        return response()->json([
            'message' => 'Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.',
        ], 422);
    }
}
