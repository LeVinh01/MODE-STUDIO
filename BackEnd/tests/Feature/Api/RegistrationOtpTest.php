<?php

namespace Tests\Feature\Api;

use App\Enums\UserStatus;
use App\Mail\RegistrationOtpMail;
use App\Models\User;
use Database\Seeders\RoleSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class RegistrationOtpTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        $this->seed(RoleSeeder::class);
        Cache::flush();
        Mail::fake();
    }

    private function registerAndCaptureOtp(string $email = 'otp@example.com', string $password = 'Password123!'): string
    {
        $response = $this->postJson('/api/auth/register', [
            'full_name'             => 'OTP User',
            'email'                 => $email,
            'password'              => $password,
            'password_confirmation' => $password,
        ]);

        $response->assertStatus(201)
            ->assertJsonPath('requires_verification', true)
            ->assertJsonMissing(['token']);

        $otpCode = '';
        Mail::assertQueued(RegistrationOtpMail::class, function (RegistrationOtpMail $mail) use ($email, &$otpCode) {
            if ($mail->hasTo($email)) {
                $otpCode = $mail->otpCode;
                return true;
            }
            return false;
        });

        $this->assertMatchesRegularExpression('/^\d{6}$/', $otpCode);

        return $otpCode;
    }

    public function test_unverified_user_cannot_login(): void
    {
        $this->registerAndCaptureOtp('unverified@example.com', 'Password123!');

        $response = $this->postJson('/api/auth/login', [
            'email'    => 'unverified@example.com',
            'password' => 'Password123!',
        ]);

        $response->assertStatus(403)
            ->assertJsonPath('code', 'EMAIL_NOT_VERIFIED');
    }

    public function test_register_stores_hashed_otp_never_plaintext(): void
    {
        $otpCode = $this->registerAndCaptureOtp('hashed@example.com');

        $user = User::where('email', 'hashed@example.com')->firstOrFail();

        $this->assertNull($user->email_verified_at);
        $this->assertNotEquals($otpCode, $user->verification_code_hash);
        $this->assertTrue(Hash::check($otpCode, $user->verification_code_hash));
        $this->assertNotNull($user->verification_code_sent_at);
        $this->assertNotNull($user->verification_code_expires_at);
    }

    public function test_verify_otp_succeeds_clears_otp_and_issues_usable_token(): void
    {
        $otpCode = $this->registerAndCaptureOtp('verify@example.com');

        $response = $this->postJson('/api/auth/register/verify', [
            'email' => '  VERIFY@EXAMPLE.COM ',
            'code'  => $otpCode,
        ]);

        $response->assertStatus(200)
            ->assertJsonStructure([
                'message',
                'user' => ['id', 'full_name', 'email', 'role', 'status', 'email_verified_at', 'last_login_at'],
                'token',
            ])
            ->assertJsonMissing(['verification_code_hash'])
            ->assertJsonMissing(['verification_code_sent_at'])
            ->assertJsonMissing(['verification_code_expires_at']);

        $user = User::where('email', 'verify@example.com')->firstOrFail();
        $this->assertNotNull($user->email_verified_at);
        $this->assertNotNull($user->last_login_at);
        $this->assertNull($user->verification_code_hash);
        $this->assertNull($user->verification_code_sent_at);
        $this->assertNull($user->verification_code_expires_at);

        $token = $response->json('token');
        $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/auth/me')
            ->assertStatus(200)
            ->assertJsonPath('user.email', 'verify@example.com');
    }

    public function test_verify_otp_rejects_expired_code(): void
    {
        $otpCode = $this->registerAndCaptureOtp('expired@example.com');

        $this->travel(11)->minutes();

        $response = $this->postJson('/api/auth/register/verify', [
            'email' => 'expired@example.com',
            'code'  => $otpCode,
        ]);

        $response->assertStatus(422)
            ->assertJsonPath('code', 'OTP_EXPIRED');

        $user = User::where('email', 'expired@example.com')->firstOrFail();
        $this->assertNull($user->email_verified_at);
        $this->assertNull($user->verification_code_hash);
    }

    public function test_verify_otp_invalidates_code_after_five_wrong_attempts(): void
    {
        $otpCode = $this->registerAndCaptureOtp('brute@example.com');
        $wrongCode = $otpCode === '000000' ? '111111' : '000000';

        // 4 lần sai đầu: còn lượt thử
        for ($i = 1; $i <= 4; $i++) {
            $this->postJson('/api/auth/register/verify', [
                'email' => 'brute@example.com',
                'code'  => $wrongCode,
            ])
                ->assertStatus(422)
                ->assertJsonPath('code', 'OTP_INVALID')
                ->assertJsonPath('remaining_attempts', 5 - $i);
        }

        // Lần sai thứ 5: vô hiệu hóa OTP
        $this->postJson('/api/auth/register/verify', [
            'email' => 'brute@example.com',
            'code'  => $wrongCode,
        ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'OTP_MAX_ATTEMPTS');

        $user = User::where('email', 'brute@example.com')->firstOrFail();
        $this->assertNull($user->verification_code_hash);
        $this->assertNull($user->email_verified_at);

        // Dù nhập mã đúng sau khi đã bị vô hiệu hóa vẫn phải bị chặn (đợi hết throttle 1 phút)
        $this->travel(61)->seconds();

        $this->postJson('/api/auth/register/verify', [
            'email' => 'brute@example.com',
            'code'  => $otpCode,
        ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'OTP_INVALID');
    }

    public function test_resend_otp_enforces_60_second_cooldown_and_invalidates_old_code(): void
    {
        $firstCode = $this->registerAndCaptureOtp('resend@example.com');

        // Gửi lại ngay lập tức -> 429 + Retry-After
        $tooSoon = $this->postJson('/api/auth/register/resend', [
            'email' => 'resend@example.com',
        ]);
        $tooSoon->assertStatus(429)
            ->assertHeader('Retry-After')
            ->assertJsonStructure(['message', 'retry_after']);

        // Sau 61 giây -> gửi lại thành công
        $this->travel(61)->seconds();

        $sentAgain = $this->postJson('/api/auth/register/resend', [
            'email' => 'resend@example.com',
        ]);
        $sentAgain->assertStatus(200)
            ->assertJsonPath('resend_available_in', 60);

        $queuedMails = Mail::queued(RegistrationOtpMail::class);
        $this->assertCount(2, $queuedMails);
        $secondCode = $queuedMails->last()->otpCode;

        // Mã cũ không còn hợp lệ (nếu khác mã mới)
        if ($secondCode !== $firstCode) {
            $this->postJson('/api/auth/register/verify', [
                'email' => 'resend@example.com',
                'code'  => $firstCode,
            ])
                ->assertStatus(422)
                ->assertJsonPath('code', 'OTP_INVALID');
        }

        // Mã mới xác minh thành công
        $this->postJson('/api/auth/register/verify', [
            'email' => 'resend@example.com',
            'code'  => $secondCode,
        ])
            ->assertStatus(200)
            ->assertJsonStructure(['user', 'token']);
    }

    public function test_verify_otp_rejects_locked_user(): void
    {
        $otpCode = $this->registerAndCaptureOtp('lockedotp@example.com');

        User::where('email', 'lockedotp@example.com')->update([
            'status' => UserStatus::Locked,
        ]);

        $this->postJson('/api/auth/register/verify', [
            'email' => 'lockedotp@example.com',
            'code'  => $otpCode,
        ])->assertStatus(403);
    }

    public function test_verify_otp_rejects_invalid_code_format_and_non_scalar_input(): void
    {
        $this->postJson('/api/auth/register/verify', [
            'email' => ['array@example.com'],
            'code'  => ['123456'],
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['email', 'code']);

        $this->postJson('/api/auth/register/verify', [
            'email' => 'format@example.com',
            'code'  => '12ab',
        ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['code']);
    }

    public function test_verify_endpoint_rate_limiter_returns_429(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/auth/register/verify', [
                'email' => 'ratelimit@example.com',
                'code'  => '123456',
            ])->assertStatus(422);
        }

        $this->postJson('/api/auth/register/verify', [
            'email' => 'ratelimit@example.com',
            'code'  => '123456',
        ])
            ->assertStatus(429)
            ->assertHeader('Retry-After');
    }
}
