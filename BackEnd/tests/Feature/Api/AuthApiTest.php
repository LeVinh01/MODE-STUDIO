<?php

namespace Tests\Feature\Api;

use App\Enums\UserStatus;
use App\Mail\RegistrationOtpMail;
use App\Models\Role;
use App\Models\User;
use Database\Seeders\RoleSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class AuthApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();

        // Chỉ seed RoleSeeder để có các role (customer, operator, admin)
        $this->seed(RoleSeeder::class);
    }

    /**
     * Helper tạo user kiểm thử
     */
    protected function createTestUser(array $attributes = []): User
    {
        $customerRole = Role::where('name', 'customer')->firstOrFail();

        return User::create(array_merge([
            'full_name'         => 'Test User',
            'email'             => 'test@example.com',
            'phone'             => '0901234567',
            'password'          => Hash::make('Secret123!'),
            'role_id'           => $customerRole->id,
            'status'            => UserStatus::Active,
            'email_verified_at' => now(),
        ], $attributes));
    }

    // =========================================================================
    // 1. ĐĂNG KÝ (REGISTER)
    // =========================================================================

    public function test_register_successfully_creates_customer_and_returns_token(): void
    {
        Mail::fake();

        $payload = [
            'full_name'             => 'Nguyen Van A',
            'email'                 => 'VANA@EXAMPLE.COM ', // Viết hoa và có khoảng trắng
            'phone'                 => ' 0912345678 ',
            'password'              => 'Password123!',
            'password_confirmation' => 'Password123!',
        ];

        $response = $this->postJson('/api/auth/register', $payload);

        $response->assertStatus(201)
            ->assertJsonStructure([
                'message',
                'requires_verification',
                'email',
                'expires_in',
                'resend_available_in',
            ])
            ->assertJsonMissing(['token'])
            ->assertJsonMissing(['password'])
            ->assertJsonMissing(['data'])
            ->assertJsonPath('requires_verification', true)
            ->assertJsonPath('email', 'vana@example.com')
            ->assertJsonPath('expires_in', 600)
            ->assertJsonPath('resend_available_in', 60);

        // Xác nhận trong database: chưa xác minh và đã lưu OTP hash
        $user = User::where('email', 'vana@example.com')->firstOrFail();
        $this->assertEquals('Nguyen Van A', $user->full_name);
        $this->assertEquals('0912345678', $user->phone);
        $this->assertEquals('active', $user->status->value);
        $this->assertNull($user->email_verified_at);
        $this->assertNotNull($user->verification_code_hash);
        $this->assertNotNull($user->verification_code_sent_at);
        $this->assertNotNull($user->verification_code_expires_at);

        Mail::assertQueued(RegistrationOtpMail::class, function (RegistrationOtpMail $mail) use ($user) {
            return $mail->hasTo($user->email)
                && strlen($mail->otpCode) === 6
                && $mail->otpCode !== $user->verification_code_hash
                && Hash::check($mail->otpCode, $user->verification_code_hash);
        });
    }

    public function test_register_ignores_client_provided_role_and_status(): void
    {
        Mail::fake();

        $adminRole = Role::where('name', 'admin')->firstOrFail();

        $payload = [
            'full_name'             => 'Hacker User',
            'email'                 => 'hacker@example.com',
            'password'              => 'Password123!',
            'password_confirmation' => 'Password123!',
            'role_id'               => $adminRole->id, // Cố tình gửi role admin
            'status'                => 'locked',       // Cố tình gửi status locked
        ];

        $response = $this->postJson('/api/auth/register', $payload);

        $response->assertStatus(201)
            ->assertJsonMissing(['token']);

        $this->assertDatabaseHas('users', [
            'email'             => 'hacker@example.com',
            'role_id'           => Role::where('name', 'customer')->first()->id,
            'status'            => 'active',
            'email_verified_at' => null,
        ]);
    }

    public function test_register_returns_422_when_email_already_exists(): void
    {
        $this->createTestUser(['email' => 'duplicate@example.com']);

        $payload = [
            'full_name'             => 'Another User',
            'email'                 => 'DUPLICATE@example.com', // Cùng email chữ hoa
            'password'              => 'Password123!',
            'password_confirmation' => 'Password123!',
        ];

        $response = $this->postJson('/api/auth/register', $payload);

        $response->assertStatus(422)
            ->assertJsonValidationErrors(['email'])
            ->assertJsonFragment([
                'email' => ['Email này đã được sử dụng.'],
            ]);
    }

    public function test_register_returns_422_for_weak_or_mismatched_password(): void
    {
        // Mật khẩu dưới 8 ký tự
        $responseShort = $this->postJson('/api/auth/register', [
            'full_name'             => 'Short Pass',
            'email'                 => 'short@example.com',
            'password'              => '1234567',
            'password_confirmation' => '1234567',
        ]);

        $responseShort->assertStatus(422)
            ->assertJsonValidationErrors(['password'])
            ->assertJsonFragment([
                'password' => ['Mật khẩu phải có tối thiểu 8 ký tự.'],
            ]);

        // Mật khẩu xác nhận không khớp
        $responseMismatch = $this->postJson('/api/auth/register', [
            'full_name'             => 'Mismatch Pass',
            'email'                 => 'mismatch@example.com',
            'password'              => 'Password123!',
            'password_confirmation' => 'Different123!',
        ]);

        $responseMismatch->assertStatus(422)
            ->assertJsonValidationErrors(['password'])
            ->assertJsonFragment([
                'password' => ['Xác nhận mật khẩu không khớp.'],
            ]);
    }

    // =========================================================================
    // 2. ĐĂNG NHẬP (LOGIN)
    // =========================================================================

    public function test_login_successfully_returns_user_and_token_and_updates_last_login(): void
    {
        $user = $this->createTestUser([
            'email'         => 'loginuser@example.com',
            'password'      => Hash::make('ValidPass123!'),
            'last_login_at' => null,
        ]);

        $payload = [
            'email'    => ' LOGINUSER@example.com ', // Chuẩn hóa hoa thường và khoảng trắng
            'password' => 'ValidPass123!',
        ];

        $response = $this->postJson('/api/auth/login', $payload);

        $response->assertStatus(200)
            ->assertJsonStructure([
                'user' => [
                    'id',
                    'full_name',
                    'email',
                    'phone',
                    'role',
                    'status',
                    'last_login_at',
                ],
                'token',
            ])
            ->assertJsonMissing(['password'])
            ->assertJsonMissing(['data']);

        $this->assertNotEmpty($response->json('token'));

        // Kiểm tra last_login_at đã được cập nhật
        $user->refresh();
        $this->assertNotNull($user->last_login_at);
    }

    public function test_login_returns_401_for_wrong_password(): void
    {
        $this->createTestUser([
            'email'    => 'user@example.com',
            'password' => Hash::make('CorrectPass123!'),
        ]);

        $response = $this->postJson('/api/auth/login', [
            'email'    => 'user@example.com',
            'password' => 'WrongPass999!',
        ]);

        $response->assertStatus(401)
            ->assertJson([
                'message' => 'Thông tin đăng nhập không chính xác.',
            ]);
    }

    public function test_login_returns_401_for_non_existent_email(): void
    {
        $response = $this->postJson('/api/auth/login', [
            'email'    => 'notfound@example.com',
            'password' => 'AnyPassword123!',
        ]);

        $response->assertStatus(401)
            ->assertJson([
                'message' => 'Thông tin đăng nhập không chính xác.',
            ]);
    }

    public function test_login_returns_403_when_account_is_locked(): void
    {
        $this->createTestUser([
            'email'    => 'locked@example.com',
            'password' => Hash::make('Secret123!'),
            'status'   => UserStatus::Locked,
        ]);

        $response = $this->postJson('/api/auth/login', [
            'email'    => 'locked@example.com',
            'password' => 'Secret123!',
        ]);

        $response->assertStatus(403)
            ->assertJson([
                'message' => 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.',
            ]);
    }

    // =========================================================================
    // 3. THÔNG TIN NGƯỜI DÙNG (/ME) VÀ ĐĂNG XUẤT (LOGOUT)
    // =========================================================================

    public function test_me_returns_user_info_with_valid_token(): void
    {
        $user = $this->createTestUser([
            'email' => 'me_test@example.com',
        ]);
        $token = $user->createToken('auth_token')->plainTextToken;

        $response = $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/auth/me');

        $response->assertStatus(200)
            ->assertJsonStructure([
                'user' => [
                    'id',
                    'full_name',
                    'email',
                    'phone',
                    'role',
                    'status',
                    'email_verified_at',
                    'last_login_at',
                ],
            ])
            ->assertJsonMissing(['password'])
            ->assertJsonPath('user.email', 'me_test@example.com')
            ->assertJsonPath('user.role', 'customer');
    }

    public function test_me_without_token_returns_401_json_without_redirect(): void
    {
        // Gọi không có token và không có Accept header đặc biệt
        $response = $this->get('/api/auth/me');

        $response->assertStatus(401)
            ->assertJson([
                'message' => 'Chưa xác thực hoặc phiên đăng nhập đã hết hạn.',
            ]);
    }

    public function test_me_with_invalid_token_returns_401_json(): void
    {
        $response = $this->withHeader('Authorization', 'Bearer invalid_token_12345')
            ->getJson('/api/auth/me');

        $response->assertStatus(401)
            ->assertJson([
                'message' => 'Chưa xác thực hoặc phiên đăng nhập đã hết hạn.',
            ]);
    }

    public function test_logout_revokes_current_token_and_cannot_be_reused(): void
    {
        $user = $this->createTestUser();
        $token = $user->createToken('auth_token')->plainTextToken;

        // Gọi đăng xuất
        $logoutResponse = $this->withHeader('Authorization', 'Bearer ' . $token)
            ->postJson('/api/auth/logout');

        $logoutResponse->assertStatus(200)
            ->assertJson([
                'message' => 'Đăng xuất thành công.',
            ]);

        // Reset auth guards giữa các request trong cùng một test method
        $this->app['auth']->forgetGuards();

        // Dùng lại token vừa đăng xuất phải bị từ chối 401
        $meResponse = $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/auth/me');

        $meResponse->assertStatus(401);
    }

    public function test_token_rejected_with_403_if_user_is_locked_after_login(): void
    {
        $user = $this->createTestUser(['status' => UserStatus::Active]);
        $token = $user->createToken('auth_token')->plainTextToken;

        // Xác nhận gọi thành công lúc còn active
        $responseActive = $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/auth/me');
        $responseActive->assertStatus(200);

        // Khóa tài khoản
        $user->update(['status' => UserStatus::Locked]);

        // Reset auth guards giữa các request trong cùng một test method
        $this->app['auth']->forgetGuards();

        // Request tiếp theo phải bị từ chối 403
        $responseLocked = $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/auth/me');

        $responseLocked->assertStatus(403)
            ->assertJson([
                'message' => 'Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.',
            ]);
    }

    // =========================================================================
    // 4. KIỂM THỬ BỔ SUNG: RATE LIMITING, EMAIL 150 KÝ TỰ, TOKEN HẾT HẠN
    // =========================================================================

    public function test_login_rate_limiting_returns_429_with_vietnamese_message_and_retry_after_header(): void
    {
        $payload = [
            'email'    => 'throttled@example.com',
            'password' => 'WrongPassword!',
        ];

        // Gửi 5 request đăng nhập thất bại
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/auth/login', $payload)->assertStatus(401);
        }

        // Request thứ 6 vượt ngưỡng 5 lần/phút -> phải nhận 429
        $response429 = $this->postJson('/api/auth/login', $payload);

        $response429->assertStatus(429)
            ->assertJson([
                'message' => 'Bạn đã thực hiện quá nhiều lần đăng nhập. Vui lòng thử lại sau 1 phút.',
            ])
            ->assertHeader('Retry-After');

        $this->assertNotEmpty($response429->headers->get('Retry-After'));
    }

    public function test_login_normalizes_email_with_spaces_and_uppercase(): void
    {
        $this->createTestUser([
            'email'    => 'case_test@example.com',
            'password' => Hash::make('MyPassword123!'),
        ]);

        $response = $this->postJson('/api/auth/login', [
            'email'    => '   CASE_TEST@EXAMPLE.COM   ',
            'password' => 'MyPassword123!',
        ]);

        $response->assertStatus(200)
            ->assertJsonPath('user.email', 'case_test@example.com');
    }

    public function test_register_and_login_return_422_when_email_exceeds_150_characters(): void
    {
        // 140 ký tự 'a' + '@example.com' (12 ký tự) = 152 ký tự (> 150)
        $longEmail = str_repeat('a', 140) . '@example.com';

        // Đăng ký email > 150 ký tự -> 422
        $regResponse = $this->postJson('/api/auth/register', [
            'full_name'             => 'Long Email User',
            'email'                 => $longEmail,
            'password'              => 'Password123!',
            'password_confirmation' => 'Password123!',
        ]);

        $regResponse->assertStatus(422)
            ->assertJsonValidationErrors(['email'])
            ->assertJsonFragment([
                'email' => ['Email không được vượt quá 150 ký tự.'],
            ]);

        // Đăng nhập email > 150 ký tự -> 422
        $loginResponse = $this->postJson('/api/auth/login', [
            'email'    => $longEmail,
            'password' => 'Password123!',
        ]);

        $loginResponse->assertStatus(422)
            ->assertJsonValidationErrors(['email'])
            ->assertJsonFragment([
                'email' => ['Email không được vượt quá 150 ký tự.'],
            ]);
    }

    public function test_token_expiration_allows_29_days_and_rejects_31_days(): void
    {
        $user = $this->createTestUser(['email' => 'expiry_test@example.com']);

        // 1. Token tạo cách đây 29 ngày (vẫn trong hạn 30 ngày / 43200 phút)
        $validNewToken = $user->createToken('valid_29_days');
        $validNewToken->accessToken->forceFill([
            'created_at' => now()->subDays(29),
        ])->save();

        $response29Days = $this->withHeader('Authorization', 'Bearer ' . $validNewToken->plainTextToken)
            ->getJson('/api/auth/me');

        $response29Days->assertStatus(200)
            ->assertJsonPath('user.email', 'expiry_test@example.com');

        $this->app['auth']->forgetGuards();

        // 2. Token tạo cách đây 31 ngày (đã quá hạn 30 ngày)
        $expiredToken = $user->createToken('expired_31_days');
        $expiredToken->accessToken->forceFill([
            'created_at' => now()->subDays(31),
        ])->save();

        $response31Days = $this->withHeader('Authorization', 'Bearer ' . $expiredToken->plainTextToken)
            ->getJson('/api/auth/me');

        $response31Days->assertStatus(401)
            ->assertJson([
                'message' => 'Chưa xác thực hoặc phiên đăng nhập đã hết hạn.',
            ]);
    }

    public function test_password_is_never_returned_in_any_auth_response(): void
    {
        Mail::fake();

        // A. Register
        $regResponse = $this->postJson('/api/auth/register', [
            'full_name'             => 'No Pass Test',
            'email'                 => 'nopass@example.com',
            'password'              => 'SecretPassword123!',
            'password_confirmation' => 'SecretPassword123!',
        ]);
        $regResponse->assertStatus(201)
            ->assertJsonMissing(['password'])
            ->assertJsonMissing(['token']);

        // Xác minh OTP
        $otpCode = null;
        Mail::assertQueued(RegistrationOtpMail::class, function (RegistrationOtpMail $mail) use (&$otpCode) {
            $otpCode = $mail->otpCode;
            return true;
        });

        $verifyResponse = $this->postJson('/api/auth/register/verify', [
            'email' => 'nopass@example.com',
            'code'  => $otpCode,
        ]);
        $verifyResponse->assertStatus(200)
            ->assertJsonMissing(['password'])
            ->assertJsonMissing(['verification_code_hash']);

        // B. Login
        $loginResponse = $this->postJson('/api/auth/login', [
            'email'    => 'nopass@example.com',
            'password' => 'SecretPassword123!',
        ]);
        $loginResponse->assertStatus(200)
            ->assertJsonMissing(['password'])
            ->assertJsonMissing(['verification_code_hash']);

        $token = $loginResponse->json('token');

        // C. Me
        $meResponse = $this->withHeader('Authorization', 'Bearer ' . $token)
            ->getJson('/api/auth/me');
        $meResponse->assertStatus(200)
            ->assertJsonMissing(['password'])
            ->assertJsonMissing(['verification_code_hash']);
    }
}
