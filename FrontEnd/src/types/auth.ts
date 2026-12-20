export type UserRole = 'customer' | 'operator' | 'admin'
export type UserStatus = 'active' | 'locked'

/**
 * Types cho Authentication DTOs từ API backend (snake_case)
 */
export interface ApiUser {
  id: number
  full_name: string
  email: string
  phone: string | null
  role: UserRole
  status: UserStatus
  email_verified_at: string | null
  last_login_at: string | null
}

export interface ApiAuthResponse {
  user: ApiUser
  token: string
}

/**
 * Types cho Frontend Domain (camelCase)
 */
export interface User {
  id: string
  fullName: string
  email: string
  phone?: string | null
  role: UserRole
  status: UserStatus
  emailVerifiedAt?: string | null
  lastLoginAt?: string | null
}

export interface AuthResult {
  user: User
  token: string
}

export interface RegisterPayload {
  fullName: string
  email: string
  phone?: string
  password: string
  passwordConfirmation: string
}

export interface RegisterResponse {
  message: string
  requires_verification: boolean
  email: string
  expires_in: number
  resend_available_in: number
}

export interface VerifyRegistrationOtpPayload {
  email: string
  code: string
}

export interface ResendRegistrationOtpResponse {
  message: string
  expires_in?: number
  resend_available_in?: number
}

export interface LoginPayload {
  email: string
  password: string
}

export interface UpdateProfilePayload {
  fullName: string
  phone?: string | null
}

export interface UpdatePasswordPayload {
  currentPassword: string
  password: string
  passwordConfirmation: string
}

export interface ForgotPasswordPayload {
  email: string
}

export interface ResetPasswordPayload {
  email: string
  token: string
  password: string
  passwordConfirmation: string
}

export interface ApiValidationErrorResponse {
  message: string
  errors?: Record<string, string[]>
}
