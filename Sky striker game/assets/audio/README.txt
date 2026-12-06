Đặt các file âm thanh MP3 thật của bạn vào thư mục này (assets/audio/).
Hệ thống js/audio.js sẽ tự động tải, giải mã, cache và áp dụng xử lý Broadcast EQ + Stadium Reverb (cho giọng nói) + Audio Ducking.
Nếu thiếu file nào, game tự chuyển sang hiệu ứng dự phòng sạch sẽ, không báo lỗi đỏ.

Danh sách file chuẩn:
- crowd_loop.mp3      : Âm nền sân vận động (lặp vòng mượt, tự tăng âm lượng khi ghi bàn / cao trào)
- goal_roar.mp3       : Tiếng khán giả bùng nổ hò reo khi ghi bàn
- siuuu.mp3           : Tiếng hô SIUUU (qua Broadcast EQ + Stadium Reverb + ducking nền)
- kick.mp3            : Tiếng sút bóng uy lực
- net_rip.mp3         : Tiếng bóng sút rách/rung lưới
- whistle.mp3         : Tiếng còi trọng tài
- comment_goal_1.mp3  : Tiếng bình luận viên hô khi ghi bàn #1 (chọn ngẫu nhiên với #2)
- comment_goal_2.mp3  : Tiếng bình luận viên hô khi ghi bàn #2 (chọn ngẫu nhiên với #1)
- comment_skill.mp3   : Tiếng bình luận viên trầm trồ khi làm Skill Move
