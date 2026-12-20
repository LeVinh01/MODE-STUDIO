<?php

namespace App\Models;

use App\Enums\UserStatus;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    use HasApiTokens;

    protected $fillable = [
        'full_name',
        'email',
        'phone',
        'password',
        'role_id',
        'status',
        'email_verified_at',
        'last_login_at',
        'locked_at',
        'lock_reason',
    ];

    protected $hidden = [
        'password',
        'verification_code_hash',
        'verification_code_sent_at',
        'verification_code_expires_at',
    ];

    protected $casts = [
        'status'                       => UserStatus::class,
        'email_verified_at'            => 'datetime',
        'last_login_at'                => 'datetime',
        'locked_at'                    => 'datetime',
        'verification_code_sent_at'    => 'datetime',
        'verification_code_expires_at' => 'datetime',
        'password'                     => 'hashed',
    ];

    public function role(): BelongsTo
    {
        return $this->belongsTo(Role::class);
    }

    public function cartItems(): HasMany
    {
        return $this->hasMany(CartItem::class);
    }

    public function orders(): HasMany
    {
        return $this->hasMany(Order::class);
    }
}