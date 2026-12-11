local path = "C:/Users/Administrator/WorkBuddy/spaces/2026_12_07_19-09-54/jinzhu-cifu-vue/tests/mame/one2.txt"
local out = io.open(path,"w")
local m = manager.machine
local cpu = m.devices[":maincpu"]
local idata = cpu.spaces["idata"]
local xdata = cpu.spaces["xdata"]
local ports = m.ioport.ports
local function press(p,f) ports[p].fields[f]:set_value(1) end
local function release(p,f) ports[p].fields[f]:set_value(0) end
local fr=0
emu.register_frame_done(function()
  fr=fr+1
  -- 8 次投币
  if fr>=400 and fr<400+8*40 and (fr-400)%40==0 then press(":P3","Coin In (投币)") end
  if fr>=400 and fr<400+8*40 and (fr-400)%40==6 then release(":P3","Coin In (投币)") end
  -- 按 5 次 Bet 1
  if fr>=760 and fr<760+5*30 and (fr-760)%30==0 then press(":KEYS1","Bet 1") end
  if fr>=760 and fr<760+5*30 and (fr-760)%30==6 then release(":KEYS1","Bet 1") end
  if fr==960 then press(":KEYS2","Start (开始)") end
  if fr==966 then release(":KEYS2","Start (开始)") end
  if fr>940 and fr%20==0 then
    local cell=idata:read_u8(0x55); local code=idata:read_u8(0x52); local gear=idata:read_u8(0x53)
    local score=idata:read_u8(0x04)*256+idata:read_u8(0x05)
    local d1=xdata:read_u8(0x56); local d2=xdata:read_u8(0x57)
    local cr=idata:read_u8(0x27)
    out:write(string.format("%d cell=%2d code=%02X gear=%d score=%5d disp=%02X%02X credit=%02X bet=%02X%02X\n",
      fr, cell, code, gear, score, d1, d2, cr, xdata:read_u8(0xE0), xdata:read_u8(0xE1)))
    out:flush()
  end
  if fr>2200 then out:close(); m:exit() end
end)
