const rootPath = require('app-root-path')
const { execSync } = require('child_process')
const fs = require('fs')
const fileSystem = require('../utils/fileSystem')
const logger = require('../utils/logger')
const request = require('../utils/request')
const str = require('../utils/str')

module.exports.downloadVideo = async function ({
  courseTitle,
  chapterTitle,
  videoTitle,
  chapterIdx,
  videoIdx,
  videoUrl,
  videoType = 'progressive',
  quality = '',
}) {
  try {
    console.log(`Downloading.... ${chapterIdx}.${videoIdx} ${videoTitle}`)
    const downloadPath = `${rootPath}/downloads/${courseTitle}/${chapterIdx}-${chapterTitle}`
    const fileName = str.sensitize(videoTitle)
    const filePath = `${downloadPath}/${chapterIdx}.${videoIdx} ${fileName}-${quality}.mp4`

    await fileSystem.isDirExitsOrCreate(downloadPath)

    // Skip if file already exists
    if (fs.existsSync(filePath)) {
      console.log(`Skipping (already exists): ${chapterIdx}.${videoIdx} ${videoTitle}`)
      return
    }

    if (!videoUrl) {
      logger.error(`No video URL found for ${chapterIdx}.${videoIdx} ${videoTitle}`)
      return
    }

    if (videoType === 'hls' || videoType === 'dash') {
      // Use ffmpeg to download HLS/DASH streams
      try {
        execSync(
          `ffmpeg -i "${videoUrl}" -c copy -bsf:a aac_adtstoasc -y "${filePath}"`,
          { stdio: 'pipe', timeout: 300000 }
        )
        logger.info(`downloaded: ${chapterIdx}.${videoIdx} ${videoTitle} [${videoType}]`)
      } catch (error) {
        console.log(`ffmpeg error for ${videoTitle}:`, error.message?.substring(0, 200))
        logger.error(`ffmpeg failed: ${chapterIdx}.${videoIdx} ${videoTitle}`)
      }
    } else {
      // Direct progressive MP4 download
      try {
        await request.download_stream(videoUrl, filePath)
        logger.info(`downloaded: ${chapterIdx}.${videoIdx} ${videoTitle} Quality:${quality}`)
      } catch (error) {
        console.log('downloadVideo.js::', error, courseTitle, videoTitle, chapterIdx, videoIdx)
        logger.error(`${error.toString()} Course:: ${courseTitle}  Vid:: ${chapterIdx}.${videoIdx} ${videoTitle}`)
      }
    }
  } catch (error) {
    console.log('downloadVideo.js:: error', error)
    logger.error(error.toString())
  }
}
