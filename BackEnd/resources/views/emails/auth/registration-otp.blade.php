<!DOCTYPE html>
<html lang="vi">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>[{{ $brandName }}] Mã xác thực đăng ký tài khoản</title>
    <style>
        body {
            margin: 0;
            padding: 0;
            background-color: #f7f7f7;
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
            color: #222222;
            -webkit-text-size-adjust: 100%;
        }
        .wrapper {
            width: 100%;
            table-layout: fixed;
            background-color: #f7f7f7;
            padding: 40px 0;
        }
        .main-container {
            max-width: 600px;
            margin: 0 auto;
            background-color: #ffffff;
            border-radius: 4px;
            overflow: hidden;
            box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
        }
        .header {
            background-color: #111111;
            padding: 28px 32px;
            text-align: center;
        }
        .brand-title {
            color: #ffffff;
            font-size: 24px;
            letter-spacing: 4px;
            margin: 0;
            font-weight: 700;
            text-transform: uppercase;
        }
        .content {
            padding: 32px;
        }
        .greeting {
            font-size: 16px;
            line-height: 1.6;
            margin-top: 0;
            margin-bottom: 20px;
        }
        .message-p {
            font-size: 14px;
            line-height: 1.6;
            color: #444444;
            margin-bottom: 24px;
        }
        .otp-wrapper {
            text-align: center;
            margin: 28px 0;
        }
        .otp-code {
            display: inline-block;
            background-color: #fafafa;
            border: 1px solid #dddddd;
            color: #111111;
            padding: 16px 32px;
            font-size: 32px;
            font-weight: 700;
            letter-spacing: 10px;
            border-radius: 4px;
            font-family: 'Courier New', Courier, monospace;
        }
        .notice-box {
            background-color: #fafafa;
            border-left: 3px solid #111111;
            padding: 14px 18px;
            margin-bottom: 12px;
            font-size: 13px;
            line-height: 1.6;
            color: #555555;
        }
        .footer {
            background-color: #fafafa;
            border-top: 1px solid #eeeeee;
            padding: 24px 32px;
            text-align: center;
            font-size: 12px;
            color: #888888;
            line-height: 1.5;
        }
    </style>
</head>
<body>
    <div class="wrapper">
        <div class="main-container">
            <div class="header">
                <h1 class="brand-title">{{ $brandName }}</h1>
            </div>

            <div class="content">
                <p class="greeting">
                    Xin chào <strong>{{ $user->full_name }}</strong>,
                </p>

                <p class="message-p">
                    Cảm ơn bạn đã đăng ký tài khoản với địa chỉ email <strong>{{ $user->email }}</strong> tại {{ $brandName }}. Vui lòng nhập mã xác thực OTP gồm 6 chữ số bên dưới để hoàn tất kích hoạt tài khoản:
                </p>

                <div class="otp-wrapper">
                    <span class="otp-code">{{ $otpCode }}</span>
                </div>

                <div class="notice-box">
                    <strong>Lưu ý quan trọng:</strong><br>
                    &bull; Mã xác thực này có hiệu lực trong vòng <strong>{{ $expiresInMinutes }} phút</strong> kể từ thời điểm gửi.<br>
                    &bull; Tuyệt đối không chia sẻ mã OTP này cho bất kỳ ai.<br>
                    &bull; Nếu bạn không thực hiện đăng ký tài khoản, vui lòng bỏ qua email này.
                </div>
            </div>

            <div class="footer">
                <p style="margin: 0 0 6px 0;">
                    Email này được gửi tự động từ hệ thống của {{ $brandName }}. Vui lòng không trả lời trực tiếp email này.
                </p>
                <p style="margin: 0;">
                    &copy; {{ date('Y') }} {{ $brandName }}. All rights reserved.
                </p>
            </div>
        </div>
    </div>
</body>
</html>
