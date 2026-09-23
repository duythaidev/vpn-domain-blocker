Pod::Spec.new do |s|
  s.name           = 'DomainBlocker'
  s.version        = '1.0.0'
  s.summary        = 'Chặn domain/website ở tầng DNS bằng VPN cục bộ (split tunnel)'
  s.description    = <<-DESC
Module native cho app chặn domain. Phía iOS, module này:
  - Cung cấp API cho JS qua Expo Modules (16 hàm, 2 sự kiện).
  - Ghi danh sách chặn vào App Group để Network Extension đọc.
  - Quản lý vòng đời NETunnelProviderManager (cài cấu hình, bật/tắt, on-demand).
  - Gửi provider message tới extension và đọc số liệu chặn về.

LƯU Ý VỀ `exclude_files`: thư mục `ios/extension/` chứa mã CHỈ dành cho target
extension (NEPacketTunnelProvider, DNS proxy). Nó bị loại khỏi podspec một cách
có chủ ý — app chính không có quyền đọc `packetFlow`, và việc subclass
NEPacketTunnelProvider trong app chính chỉ tổ làm phình binary. Config plugin
(`plugins/withVpnConfigIos.ts`) sao chép riêng thư mục đó vào target extension.

Thư mục `ios/shared/` thì ngược lại: nó PHẢI được biên dịch vào CẢ HAI target,
vì chuẩn hoá domain và so khớp rule phải cho ra kết quả GIỐNG HỆT nhau ở hai phía.
Lệch một chỗ là app chặn một đằng, extension chặn một nẻo — lỗi im lặng.
                       DESC
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    # Whole-module optimisation: file này gồm nhiều file nhỏ gọi nhau trên đường nóng
    # (DNS). Không có WMO, Swift không thể inline xuyên file và mỗi truy vấn DNS phải
    # trả giá cho vài lần dispatch động.
    'SWIFT_COMPILATION_MODE' => 'wholemodule',
    'SWIFT_VERSION' => '5.0',
  }

  s.source_files = 'ios/**/*.{h,m,mm,swift}'
  # Xem ghi chú ở `s.description` phía trên.
  s.exclude_files = 'ios/extension/**/*'

  # NetworkExtension: cần cho NETunnelProviderManager / NETunnelProviderProtocol.
  # Network: cần cho NWConnection (chỉ dùng ở extension, nhưng khai báo ở đây để
  # nếu có file dùng chung nào cần thì không phải sửa podspec sau này).
  s.frameworks = 'NetworkExtension', 'Network', 'Foundation'
end
