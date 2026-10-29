import { expect, it } from 'vitest';
import { readWechatVideoSources, wechatVideoUrl } from '../libs/reading/web-video.server';
it('reads literal video URLs with escaped entities, without executing JavaScript', () => {
  const html = `<script>throw new Error('never executed'); var data={video_id:'wxv_safe', mp_video_trans_info:[{url:'http://mpvideo.qpic.cn/clip.mp4?key=a\\x26amp;time=1'}]};</script>`;
  expect(readWechatVideoSources(html).get('wxv_safe')).toBe('https://mpvideo.qpic.cn/clip.mp4?key=a&time=1');
  for (const url of ['https://evil.example/video.mp4','https://mpvideo.qpic.cn.evil.example/video.mp4','javascript:alert(1)','http://127.0.0.1/video.mp4','https://mpvideo.qpic.cn/script.js']) expect(wechatVideoUrl(url)).toBeUndefined();
  expect(readWechatVideoSources(`<script>var data={video_id:'wxv_bad',mp_video_trans_info:[{url:'https://mpvideo.qpic.cn/clip.mp4'}],is_mp_video_forbid:'1' * 1}</script>`).size).toBe(0);
});
