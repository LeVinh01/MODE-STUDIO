<?php

use App\Http\Controllers\Api\Admin\AdminCategoryController;
use App\Http\Controllers\Api\Admin\AdminColorController;
use App\Http\Controllers\Api\Admin\AdminCustomerController;
use App\Http\Controllers\Api\Admin\AdminDashboardController;
use App\Http\Controllers\Api\Admin\AdminLookupController;
use App\Http\Controllers\Api\Admin\AdminOrderController;
use App\Http\Controllers\Api\Admin\AdminProductController;
use App\Http\Controllers\Api\Admin\AdminProductImageController;
use App\Http\Controllers\Api\Admin\AdminStockController;
use App\Http\Controllers\Api\Admin\AdminStockReceiptController;
use App\Http\Controllers\Api\Admin\AdminVariantController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\CartController;
use App\Http\Controllers\Api\CategoryController;
use App\Http\Controllers\Api\OrderController;
use App\Http\Controllers\Api\PaymentController;
use App\Http\Controllers\Api\ProductController;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
*/

// Endpoint kiểm tra sức khỏe hệ thống
Route::get('/health', function (): JsonResponse {
    return response()->json([
        'status' => 'ok',
    ]);
});

// Authentication API (Personal Access Token, Bearer header)
Route::prefix('auth')->group(function () {
    Route::post('/register', [AuthController::class, 'register'])->middleware('throttle:register');
    Route::post('/register/verify', [AuthController::class, 'verifyRegistrationOtp'])->middleware('throttle:register-verify');
    Route::post('/register/resend', [AuthController::class, 'resendRegistrationOtp'])->middleware('throttle:register-resend');
    Route::post('/login', [AuthController::class, 'login'])->middleware('throttle:login');
    Route::post('/forgot-password', [AuthController::class, 'forgotPassword'])->middleware('throttle:password-reset');
    Route::post('/reset-password', [AuthController::class, 'resetPassword'])->middleware('throttle:password-reset');

    Route::middleware(['auth:sanctum', 'active'])->group(function () {
        Route::post('/logout', [AuthController::class, 'logout']);
        Route::get('/me', [AuthController::class, 'me']);
    });
});

// User Profile & Password API (yêu cầu đăng nhập)
Route::middleware(['auth:sanctum', 'active'])->prefix('user')->group(function () {
    Route::put('/profile', [AuthController::class, 'updateProfile'])->middleware('throttle:60,1');
    Route::put('/password', [AuthController::class, 'updatePassword'])->middleware('throttle:30,1');
});

// Cart API
// Báo giá giỏ hàng khách vãng lai (công khai, có rate limit)
Route::post('/cart/quote', [CartController::class, 'quote'])
    ->middleware('throttle:cart-quote')
    ->name('cart.quote');

// Giỏ hàng người dùng (yêu cầu đăng nhập, mỗi người một giỏ)
Route::middleware(['auth:sanctum', 'active'])->prefix('cart')->group(function () {
    Route::get('/', [CartController::class, 'index']);
    Route::post('/items', [CartController::class, 'store']);
    Route::patch('/items/{id}', [CartController::class, 'update'])->where('id', '[0-9]+');
    Route::delete('/items/{id}', [CartController::class, 'destroy']);
    Route::delete('/', [CartController::class, 'clear']);
    Route::post('/merge', [CartController::class, 'merge'])->name('cart.merge');
});

// Orders API (yêu cầu đăng nhập)
Route::middleware(['auth:sanctum', 'active'])->prefix('orders')->group(function () {
    Route::get('/', [OrderController::class, 'index']);
    Route::post('/', [OrderController::class, 'store']);
    Route::get('/{order_code}', [OrderController::class, 'show']);
    Route::post('/{order_code}/cancel', [OrderController::class, 'cancel']);
    Route::post('/{order_code}/payment/vnpay', [PaymentController::class, 'createVnPayUrl'])
        ->middleware('throttle:payment-vnpay');
});

// Payment API (VNPay Return / Verify - public callback)
Route::prefix('payment/vnpay')->group(function () {
    Route::post('/verify', [PaymentController::class, 'verifyVnPayReturn'])
        ->middleware('throttle:payment-vnpay');
});

// Admin & Operator Orders Management API
Route::middleware(['auth:sanctum', 'active', 'role:admin,operator'])
    ->prefix('admin/orders')->group(function () {
        Route::get('/', [AdminOrderController::class, 'index']);
        Route::get('/{order_code}', [AdminOrderController::class, 'show']);
        Route::patch('/{order_code}/status', [AdminOrderController::class, 'updateStatus']);
        Route::post('/{order_code}/refund', [AdminOrderController::class, 'confirmRefund'])
            ->middleware('role:admin');
    });

// Admin & Operator Read-only Catalog & Stock API
Route::middleware(['auth:sanctum', 'active', 'role:admin,operator'])
    ->prefix('admin')->group(function () {
        Route::get('/lookups', [AdminLookupController::class, 'index']);
        Route::get('/products', [AdminProductController::class, 'index']);
        Route::get('/products/{id}', [AdminProductController::class, 'show']);

        Route::get('/variants/{variant_id}/stock-adjustments', [AdminStockController::class, 'history']);
        Route::get('/stock/low', [AdminStockController::class, 'lowStock']);

        // Stock Receipt: Admin & Operator chỉ được xem
        Route::get('/stock/receipts', [AdminStockReceiptController::class, 'index']);
        Route::get('/stock/receipts/{receiptId}', [AdminStockReceiptController::class, 'show'])
            ->whereNumber('receiptId');

        Route::get('/colors', [AdminColorController::class, 'index']);
        Route::get('/colors/{id}', [AdminColorController::class, 'show'])->whereNumber('id');
        Route::get('/categories', [AdminCategoryController::class, 'index']);
        Route::get('/categories/{id}', [AdminCategoryController::class, 'show'])->whereNumber('id');

        // Admin & Operator Customer Management (Read-Only)
        Route::get('/customers', [AdminCustomerController::class, 'index']);
        Route::get('/customers/{id}', [AdminCustomerController::class, 'show'])->whereNumber('id');

        // Admin & Operator Dashboard API
        Route::get('/dashboard', [AdminDashboardController::class, 'index']);
        Route::prefix('dashboard')->group(function () {
            Route::get('/summary', [AdminDashboardController::class, 'summary']);
            Route::get('/revenue', [AdminDashboardController::class, 'revenue']);
            Route::get('/top-products', [AdminDashboardController::class, 'topProducts']);
        });
    });

// Admin Only Catalog, Image & Stock Write API
Route::middleware(['auth:sanctum', 'active', 'role:admin'])
    ->prefix('admin')->group(function () {
        Route::post('/products', [AdminProductController::class, 'store']);
        Route::match(['put', 'patch'], '/products/{id}', [AdminProductController::class, 'update']);
        Route::delete('/products/{id}', [AdminProductController::class, 'destroy']);

        Route::post('/products/{id}/variants', [AdminVariantController::class, 'store']);
        Route::match(['put', 'patch'], '/variants/{variant_id}', [AdminVariantController::class, 'update']);
        Route::delete('/variants/{variant_id}', [AdminVariantController::class, 'destroy']);

        Route::post('/variants/{variant_id}/stock', [AdminStockController::class, 'adjust']);

        // Stock Receipt: Chỉ Admin được tạo phiếu nhập (thủ công hoặc CSV)
        Route::post('/stock/receipts', [AdminStockReceiptController::class, 'store']);
        Route::post('/stock/receipts/csv/preview', [AdminStockReceiptController::class, 'previewCsv'])
            ->name('admin.stock.receipts.csv.preview');
        Route::post('/stock/receipts/csv/import', [AdminStockReceiptController::class, 'importCsv'])
            ->name('admin.stock.receipts.csv.import');

        Route::post('/products/{id}/images', [AdminProductImageController::class, 'upload']);
        Route::match(['put', 'patch'], '/products/{id}/images/{image_id}', [AdminProductImageController::class, 'update']);
        Route::delete('/products/{id}/images/{image_id}', [AdminProductImageController::class, 'destroy']);

        Route::post('/colors', [AdminColorController::class, 'store']);
        Route::match(['put', 'patch'], '/colors/{id}', [AdminColorController::class, 'update'])->whereNumber('id');
        Route::delete('/colors/{id}', [AdminColorController::class, 'destroy'])->whereNumber('id');

        Route::post('/categories', [AdminCategoryController::class, 'store']);
        Route::match(['put', 'patch'], '/categories/{id}', [AdminCategoryController::class, 'update'])->whereNumber('id');
        Route::post('/categories/{id}/image', [AdminCategoryController::class, 'uploadImage'])->whereNumber('id');
        Route::delete('/categories/{id}/image', [AdminCategoryController::class, 'removeImage'])->whereNumber('id');

        // Admin Only Customer Status (Lock / Unlock)
        Route::patch('/customers/{id}/status', [AdminCustomerController::class, 'updateStatus'])
            ->whereNumber('id');
    });

// Public read-only API (không có prefix /v1)
Route::get('/categories', [CategoryController::class, 'index']);
Route::get('/products/suggestions', [ProductController::class, 'suggestions'])
    ->middleware('throttle:suggestions');
Route::get('/products/best-sellers', [ProductController::class, 'bestSellers'])
    ->middleware('throttle:60,1');
Route::get('/products/recommendations', [ProductController::class, 'recommendations'])
    ->middleware('throttle:60,1');
Route::get('/products/by-ids', [ProductController::class, 'byIds'])
    ->middleware('throttle:60,1');
Route::get('/products', [ProductController::class, 'index']);
Route::get('/products/{slug}', [ProductController::class, 'show'])->where('slug', '[a-z0-9\-]+');