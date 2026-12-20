<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('verification_code_hash')->nullable();
            $table->dateTime('verification_code_sent_at')->nullable();
            $table->dateTime('verification_code_expires_at')->nullable();
        });

        // Giữ quyền đăng nhập cho tài khoản đã tồn tại trước khi
        // triển khai chức năng xác thực email.
        DB::table('users')
            ->whereNull('email_verified_at')
            ->update(['email_verified_at' => now()]);
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn([
                'verification_code_hash',
                'verification_code_sent_at',
                'verification_code_expires_at',
            ]);
        });
    }
};