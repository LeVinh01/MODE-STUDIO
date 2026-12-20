<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // Rate limiter cho đăng nhập: 5 lần/phút theo cặp email + IP
        RateLimiter::for('login', function (Request $request) {
            $email = strtolower(trim((string) $request->input('email')));
            return Limit::perMinute(5)->by($email . '|' . $request->ip())->response(function (Request $request, array $headers) {
                return response()->json([
                    'message' => 'Bạn đã thực hiện quá nhiều lần đăng nhập. Vui lòng thử lại sau 1 phút.',
                ], 429, $headers);
            });
        });

        // Rate limiter cho đăng ký: 5 lần/phút theo IP
        RateLimiter::for('register', function (Request $request) {
            return Limit::perMinute(5)->by($request->ip())->response(function (Request $request, array $headers) {
                return response()->json([
                    'message' => 'Bạn đã thực hiện quá nhiều lần đăng ký. Vui lòng thử lại sau 1 phút.',
                ], 429, $headers);
            });
        });

        // Rate limiter cho xác minh OTP đăng ký: 5 lần/phút theo email + IP
        RateLimiter::for('register-verify', function (Request $request) {
            $rawEmail = $request->input('email', '');
            $email = is_string($rawEmail) ? strtolower(trim($rawEmail)) : '';
            return Limit::perMinute(5)->by($email . '|' . $request->ip())->response(function (Request $request, array $headers) {
                return response()->json([
                    'message' => 'Bạn đã nhập mã xác thực quá nhiều lần. Vui lòng thử lại sau 1 phút.',
                ], 429, $headers);
            });
        });

        // Rate limiter cho gửi lại OTP: 5 lần/phút theo email + IP
        RateLimiter::for('register-resend', function (Request $request) {
            $rawEmail = $request->input('email', '');
            $email = is_string($rawEmail) ? strtolower(trim($rawEmail)) : '';
            return Limit::perMinute(5)->by($email . '|' . $request->ip())->response(function (Request $request, array $headers) {
                return response()->json([
                    'message' => 'Bạn đã yêu cầu gửi lại mã quá nhiều lần. Vui lòng thử lại sau 1 phút.',
                ], 429, $headers);
            });
        });

        // Rate limiter cho báo giá giỏ hàng khách (quote): cấu hình từ shop.cart.quote_throttle (mặc định 60/phút theo IP)
        RateLimiter::for('cart-quote', function (Request $request) {
            $maxAttempts = (int) config('shop.cart.quote_throttle', 60);
            return Limit::perMinute($maxAttempts)->by($request->ip())->response(function (Request $request, array $headers) {
                return response()->json([
                    'message' => 'Bạn đã gửi quá nhiều yêu cầu tính giá giỏ hàng. Vui lòng thử lại sau 1 phút.',
                ], 429, $headers);
            });
        });

        // Rate limiter cho thanh toán VNPay: 20 lần/phút theo user ID hoặc IP
        RateLimiter::for('payment-vnpay', function (Request $request) {
            $identifier = $request->user()?->id ? ('user:' . $request->user()->id) : ('ip:' . $request->ip());
            return Limit::perMinute(20)->by($identifier)->response(function (Request $request, array $headers) {
                return response()->json([
                    'message' => 'Bạn đã gửi quá nhiều yêu cầu thanh toán. Vui lòng thử lại sau 1 phút.',
                ], 429, $headers);
            });
        });

        // Rate limiter cho gợi ý tìm kiếm sản phẩm: 60 lần/phút theo IP
        RateLimiter::for('suggestions', function (Request $request) {
            return Limit::perMinute(60)->by($request->ip())->response(function (Request $request, array $headers) {
                return response()->json([
                    'message' => 'Bạn đã gửi quá nhiều yêu cầu tìm kiếm gợi ý. Vui lòng thử lại sau 1 phút.',
                ], 429, $headers);
            });
        });

        // Rate limiter cho quên và đặt lại mật khẩu: 5 lần/phút theo cặp email + IP
        RateLimiter::for('password-reset', function (Request $request) {
            $email = strtolower(trim((string) $request->input('email', '')));
            return Limit::perMinute(5)->by($email . '|' . $request->ip())->response(function (Request $request, array $headers) {
                return response()->json([
                    'message' => 'Bạn đã gửi yêu cầu quá nhiều lần. Vui lòng thử lại sau 1 phút.',
                ], 429, $headers);
            });
        });
    }
}
